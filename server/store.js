// What the server keeps between restarts (server/db.js has the schema): the lookup cache, the
// passes over home, the logbook of sightings, own receiver coverage and a summary per day.
// Days and hours are the server's local time (set TZ if the machine runs on UTC).
import { openDb } from './db.js';
import { QUIET_MS } from './passes.js';
import { ENCOUNTER_MS, sameEncounter, sightingOf } from '../core/sightings.js';

const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const DAY_MS = 86400000;

export function openStore(dataDir) {
  const db = openDb(dataDir);

  // --- lookups (server/lookup.js) ---
  const lookups = {
    get(kind, key) {
      const r = db.get('SELECT status, data, at, retry_at, tries FROM lookups WHERE kind = ? AND key = ?', kind, key);
      return r && { status: r.status, data: r.data ? JSON.parse(r.data) : null, at: r.at, retryAt: r.retry_at, tries: r.tries };
    },
    put(kind, key, e) {
      db.run(`INSERT OR REPLACE INTO lookups (kind, key, status, data, at, retry_at, tries) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        kind, key, e.status, e.data == null ? null : JSON.stringify(e.data), e.at, e.retryAt ?? null, e.tries ?? 0);
    },
  };

  // --- passes ---
  // A pass that continues one already stored (a restart mid-pass, two servers on one data
  // directory) is merged into it instead of adding a row.
  function recordPass(p) {
    const d = new Date(p.at);
    return db.tx(() => {
      const prev = db.get('SELECT id, dist FROM passes WHERE hex = ? AND last_at >= ? ORDER BY last_at DESC LIMIT 1', p.hex, p.firstAt - QUIET_MS);
      const values = [p.at, dayOf(p.at), d.getHours(), p.callsign, p.registration, p.type, p.model, p.origin ?? null, p.destination ?? null,
        p.airline ?? null, p.dist, p.elev, p.alt, p.bearing, p.src, p.own ? 1 : 0];
      if (!prev) {
        return db.run(`INSERT INTO passes (at, day, hour, callsign, registration, type, model, origin, destination, airline,
          dist, elev, alt, bearing, src, own, first_at, last_at, max_elev, hex) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ...values, p.firstAt, p.lastAt, p.maxElev, p.hex).lastInsertRowid;
      }
      if (p.dist < prev.dist) db.run(`UPDATE passes SET at = ?, day = ?, hour = ?, callsign = coalesce(?, callsign), registration = coalesce(?, registration),
        type = coalesce(?, type), model = coalesce(?, model), origin = coalesce(?, origin), destination = coalesce(?, destination),
        airline = coalesce(?, airline), dist = ?, elev = ?, alt = ?, bearing = ?, src = ?, own = max(own, ?) WHERE id = ?`, ...values, prev.id);
      db.run('UPDATE passes SET first_at = min(first_at, ?), last_at = max(last_at, ?), max_elev = max(max_elev, ?), own = max(own, ?) WHERE id = ?',
        p.firstAt, p.lastAt, p.maxElev, p.own ? 1 : 0, prev.id);
      return prev.id;
    });
  }

  // Lookups that finish after the pass was written fill in its blanks.
  function fillRoute(callsign, r, since) {
    db.run(`UPDATE passes SET origin = ?, destination = ?, airline = coalesce(airline, ?)
      WHERE callsign = ? AND at >= ? AND origin IS NULL`, r.origin, r.destination, r.airline, callsign, since);
  }
  function fillAircraft(hex, a, since) {
    db.run(`UPDATE passes SET registration = coalesce(registration, ?), type = coalesce(type, ?), model = coalesce(model, ?)
      WHERE hex = ? AND last_at >= ?`, a.registration, a.type, a.model, hex, since);
  }

  const PASS = `at, hex, callsign, registration, type, model, origin, destination, airline, dist, elev, max_elev AS maxElev,
    alt, bearing, src, own, first_at AS firstAt, last_at AS lastAt`;
  function history({ since = 0, until = 8.64e15, limit = 50 } = {}) {
    return db.all(`SELECT ${PASS} FROM passes WHERE at >= ? AND at < ? ORDER BY at DESC, id DESC LIMIT ?`, since, until, limit)
      .map((r) => ({ ...r, own: !!r.own }));
  }
  const countDay = (day) => db.get('SELECT count(*) AS n FROM passes WHERE day = ?', day).n;

  // Aggregates over the whole history; each is one indexed GROUP BY.
  function stats(now = Date.now(), { days = 30, newDays = 7, top = 10, maxTypes = 500 } = {}) {
    const since = dayOf(now - (days - 1) * DAY_MS), newSince = now - newDays * DAY_MS;
    const totals = db.get('SELECT count(*) AS passes, count(DISTINCT hex) AS aircraft, count(DISTINCT type) AS types, min(at) AS since FROM passes');
    return {
      totals: { ...totals, today: countDay(dayOf(now)) },
      perDay: db.all('SELECT day, count(*) AS n FROM passes WHERE day >= ? GROUP BY day ORDER BY day', since),
      topTypes: db.all(`SELECT type, max(model) AS model, count(*) AS n FROM passes WHERE type IS NOT NULL
        GROUP BY type ORDER BY n DESC, type LIMIT ?`, top),
      topAirlines: db.all(`SELECT airline, count(*) AS n FROM passes WHERE airline IS NOT NULL
        GROUP BY airline ORDER BY n DESC, airline LIMIT ?`, top),
      // Seen for the first time in the last newDays.
      newTypes: db.all(`SELECT type, max(model) AS model, min(at) AS first, count(*) AS n FROM passes WHERE type IS NOT NULL
        GROUP BY type HAVING first >= ? ORDER BY first DESC LIMIT ?`, newSince, top),
      newRegistrations: db.all(`SELECT registration, max(type) AS type, min(at) AS first, count(*) AS n FROM passes WHERE registration IS NOT NULL
        GROUP BY registration HAVING first >= ? ORDER BY first DESC LIMIT ?`, newSince, top),
      rarestTypes: db.all(`SELECT type, max(model) AS model, count(*) AS n, max(at) AS last FROM passes WHERE type IS NOT NULL
        GROUP BY type ORDER BY n, last DESC LIMIT ?`, top),
      busiestHours: db.all('SELECT hour, count(*) AS n FROM passes GROUP BY hour ORDER BY hour'),
      // Every type that has passed over, for the collection: what is still to catch, what is rare here.
      types: db.all(`SELECT type, max(model) AS model, count(*) AS n, min(at) AS first, max(at) AS last FROM passes
        WHERE type IS NOT NULL GROUP BY type ORDER BY n DESC, type LIMIT ?`, maxTypes),
      days: db.all('SELECT day, heard, own_heard AS ownHeard, max_range AS maxRange FROM daily WHERE day >= ? ORDER BY day', since),
    };
  }

  // --- daily summary: distinct aircraft heard (any source, own receivers) and own max range ---
  function heard(hexes, own, maxRange, now = Date.now()) {
    const day = dayOf(now);
    db.tx(() => {
      db.run('INSERT OR IGNORE INTO daily (day) VALUES (?)', day);
      let added = 0;
      for (const hex of hexes) added += db.run('INSERT OR IGNORE INTO day_hex (day, hex, own) VALUES (?, ?, ?)', day, hex, own ? 1 : 0).changes;
      if (added) db.run(`UPDATE daily SET ${own ? 'own_heard = own_heard' : 'heard = heard'} + ? WHERE day = ?`, added, day);
      if (maxRange) db.run('UPDATE daily SET max_range = max(max_range, ?) WHERE day = ?', maxRange, day);
    });
  }
  const heardToday = (now = Date.now()) => db.all('SELECT hex, own FROM day_hex WHERE day = ?', dayOf(now));

  // --- coverage per own source: furthest position per bearing sector, all time ---
  function loadCoverage() {
    const out = {};
    for (const r of db.all('SELECT src, sector, dist FROM coverage')) (out[r.src] ??= [])[r.sector] = r.dist;
    return out;
  }
  function saveCoverage(src, sectors) {
    db.tx(() => sectors.forEach((d, i) => {
      if (d > 0) db.run('INSERT INTO coverage (src, sector, dist) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET dist = max(dist, excluded.dist)', src, i, d);
    }));
  }

  // --- the logbook: one row per sighting, many per aircraft (core/sightings.js) ---
  const COLS = ['id', 'hex', 'at', 'callsign', 'registration', 'type', 'aircraft', 'airline', 'origin', 'destination', 'origin_city', 'destination_city', 'leg', 'place'];
  const SIGHTING = `id, hex, at, callsign, registration, type, aircraft, airline, origin, destination,
    origin_city AS originCity, destination_city AS destinationCity, leg, place`;
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
  const ID = /^[\w~-]{1,64}$/, HEX = /^[0-9a-f~]{1,10}$/i;
  const read = ({ place, ...s }) => (place ? { ...s, place: JSON.parse(place) } : s); // no place: not known, or taken off
  // What the browser sent, checked: null when it is not a sighting. A place that is none is left out.
  function clean(e, now) {
    if (typeof e?.hex !== 'string' || !HEX.test(e.hex) || typeof e.id !== 'string' || !ID.test(e.id)) return null;
    const fields = ['callsign', 'registration', 'type', 'aircraft', 'airline', 'origin', 'destination', 'originCity', 'destinationCity', 'leg'];
    const at = Number.isFinite(e.at) && e.at > 0 && e.at < now + DAY_MS ? Math.round(e.at) : now;
    return sightingOf({ ...Object.fromEntries(fields.map((k) => [k, str(e[k])])), hex: e.hex, place: e.place }, at, e.id);
  }
  const row = (id) => db.get(`SELECT ${SIGHTING} FROM sightings WHERE id = ?`, id);
  const insert = (s, ignore = false) => db.run(`INSERT ${ignore ? 'OR IGNORE ' : ''}INTO sightings (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`,
    s.id, s.hex, s.at, s.callsign, s.registration, s.type, s.aircraft, s.airline, s.origin, s.destination, s.originCity, s.destinationCity, s.leg, s.place ? JSON.stringify(s.place) : null).changes > 0;
  const byId = (id) => { const s = row(id); return s && read(s); };
  const list = (hex) => (hex
    ? db.all(`SELECT ${SIGHTING} FROM sightings WHERE hex = ? ORDER BY at DESC, id`, hex.toLowerCase())
    : db.all(`SELECT ${SIGHTING} FROM sightings ORDER BY at DESC, id`)).map(read);
  const sightings = {
    list,
    // Idempotent: the same id again, or another mark of the same encounter (two phones, a retry),
    // gives back the sighting already kept. The first known place stays, unless it was taken off.
    // null: not a sighting.
    mark(e, now = Date.now()) {
      const s = clean(e, now);
      if (!s) return null;
      return db.tx(() => {
        const kept = row(s.id) ?? db.all(`SELECT ${SIGHTING} FROM sightings WHERE hex = ? AND at > ? AND at < ? ORDER BY at DESC`,
          s.hex, s.at - ENCOUNTER_MS, s.at + ENCOUNTER_MS).find((x) => sameEncounter(x, s));
        if (!kept) insert(s);
        else if (kept.place === null && s.place) db.run('UPDATE sightings SET place = ? WHERE id = ?', JSON.stringify(s.place), kept.id);
        return byId(kept?.id ?? s.id);
      });
    },
    // This sighting only. The aircraft's other sightings stay.
    unmark: (id) => db.run('DELETE FROM sightings WHERE id = ?', id).changes > 0,
    // false: no such sighting. '' rather than NULL, so that no later mark of it brings a place back.
    removePlace: (id) => db.run("UPDATE sightings SET place = '' WHERE id = ?", id).changes > 0,

    // The API before sightings (/api/seen): one entry per aircraft, its latest sighting.
    latest() {
      const out = new Map();
      for (const s of list()) if (!out.has(s.hex)) out.set(s.hex, s);
      return [...out.values()];
    },
    // An old browser logbook entry: one per aircraft, so sent twice it is kept once.
    importOld(e, now = Date.now()) {
      const s = typeof e?.hex === 'string' && clean({ ...e, id: `seen-${e.hex.toLowerCase()}` }, now);
      return !!s && insert(s, true);
    },
    unmarkLatest(hex) {
      const s = db.get('SELECT id FROM sightings WHERE hex = ? ORDER BY at DESC LIMIT 1', hex.toLowerCase());
      return !!s && sightings.unmark(s.id);
    },
  };

  // How often an aircraft passed over home, as far back as the history goes: visits, not sightings.
  const visitsOf = (hex) => db.get('SELECT count(*) AS count, min(at) AS first, max(at) AS last FROM passes WHERE hex = ?', hex.toLowerCase());

  // --- retention ---
  function prune(retainDays, now = Date.now()) {
    db.run('DELETE FROM day_hex WHERE day < ?', dayOf(now - 2 * DAY_MS)); // only today's are needed, for counting
    db.run("DELETE FROM lookups WHERE at < ? AND (status != 'ok' OR at < ?)", now - 30 * DAY_MS, now - 180 * DAY_MS);
    if (retainDays) db.run('DELETE FROM passes WHERE at < ?', now - retainDays * DAY_MS);
  }

  return { db, lookups, recordPass, fillRoute, fillAircraft, history, countDay, stats, heard, heardToday, loadCoverage, saveCoverage, sightings, visitsOf, prune, close: () => db.close() };
}
