// The way every plane took, as each source reported it, kept until somebody deletes it on the Station's
// Storage page (docs/station.md). One track per flight and source, thinned while it is recorded
// (core/tracks.js), in a database of its own, tracks.sqlite, so that it can be deleted or left out of a backup.
import { AGES, compact, createTrack, addPoint, FLIGHT_MS, pack, TRACKS_MAX, unpack } from '../core/tracks.js';
import { addFlight, FLOWN } from '../core/heat.js';
import { DAY_MS, dayOf } from '../core/time.js';
import { openDb } from './db.js';
import { createHeat, HEAT_TABLE } from './heat.js';

const MIGRATIONS = [
  `CREATE TABLE tracks (
     id INTEGER PRIMARY KEY, src TEXT NOT NULL, own INTEGER NOT NULL, hex TEXT NOT NULL, callsign TEXT, registration TEXT, type TEXT,
     start_at INTEGER NOT NULL, end_at INTEGER NOT NULL, compacted INTEGER NOT NULL DEFAULT 0,
     points INTEGER NOT NULL, bytes INTEGER NOT NULL, data BLOB NOT NULL);
   CREATE INDEX tracks_end ON tracks (end_at, compacted, points, bytes);
   CREATE INDEX tracks_hex ON tracks (hex, end_at);`,
  // Where flights went, added up. counted: whether a track is in there.
  `ALTER TABLE tracks ADD COLUMN counted INTEGER NOT NULL DEFAULT 0;
   CREATE INDEX tracks_uncounted ON tracks (end_at) WHERE counted = 0;
   ${HEAT_TABLE}`,
];
export const SAVE_MS = 60000; // a crash loses this much of the tracks in progress
const WORK_MS = 2000;         // one request compacts or deletes for this long, then says there is more
const CHUNK = { count: 200, compact: 100, remove: 1000, pages: 2000 }; // between two of them the server does its other work
const SAMPLE = 40;            // tracks looked at to say what compacting would save
const breathe = () => new Promise((done) => { setTimeout(done, 0); });

// dir: the data directory, null for memory (tests).
export function createTracks({ dir, simulated = false, now: clock = Date.now, workMs = WORK_MS }) {
  const db = openDb(dir, { simulated, file: 'tracks.sqlite', migrations: MIGRATIONS });
  // Lets the file shrink after deleting. Only a new database takes this without being written anew.
  if (db.get('PRAGMA auto_vacuum').auto_vacuum !== 2) { db.exec('PRAGMA auto_vacuum = INCREMENTAL'); db.exec('VACUUM'); }

  const heat = createHeat(db, FLOWN);
  const open = new Map(); // src + hex -> { id (null: never saved), src, own, hex, callsign, registration, type, track, dirty }
  const lastOf = (o) => o.track.points.at(-1).t;

  // --- recording: an observer of the feed ---
  function observe(aircraft, source) {
    for (const a of aircraft) {
      if (a.alt_baro === 'ground' || !Number.isFinite(a.pos_at)) continue;
      const key = `${source.id}\n${a.hex}`, callsign = a.flight?.trim() || null;
      const same = (o) => a.pos_at - lastOf(o) < FLIGHT_MS && (!callsign || !o.callsign || callsign === o.callsign);
      let o = open.get(key) ?? resumed(source, a.hex, a.pos_at);
      if (o && !same(o)) { save([o]); o = null; }
      o ??= { id: null, src: source.id, own: !!source.own, hex: a.hex, callsign: null, registration: null, type: null, track: createTrack(), dirty: false };
      open.set(key, o);
      const alt = [a.alt_baro, a.alt_geom].find(Number.isFinite) ?? null;
      if (!addPoint(o.track, { t: a.pos_at, lat: a.lat, lon: a.lon, alt })) continue;
      o.callsign ??= callsign; o.registration ??= a.r ?? null; o.type ??= a.t ?? null;
      o.dirty = true;
    }
  }
  // A track saved before a restart goes on.
  function resumed(source, hex, t) {
    const r = db.get('SELECT * FROM tracks WHERE hex = ? AND src = ? AND end_at > ? AND compacted = 0 ORDER BY end_at DESC LIMIT 1', hex, source.id, t - FLIGHT_MS);
    return r && { id: r.id, src: r.src, own: !!r.own, hex, callsign: r.callsign, registration: r.registration, type: r.type, track: createTrack(unpack(r.data)), dirty: false };
  }

  function save(list = open.values()) {
    const due = [...list].filter((o) => o.dirty && o.track.points.length > 1);
    if (due.length) db.tx(() => {
      for (const o of due) {
        const { points } = o.track, data = pack(points);
        const row = [o.callsign, o.registration, o.type, points[0].t, lastOf(o), points.length, data.length, data];
        if (o.id == null) o.id = Number(db.run('INSERT INTO tracks (callsign, registration, type, start_at, end_at, points, bytes, data, src, own, hex) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', ...row, o.src, +o.own, o.hex).lastInsertRowid);
        else db.run('UPDATE tracks SET callsign = ?, registration = ?, type = ?, start_at = ?, end_at = ?, points = ?, bytes = ?, data = ? WHERE id = ?', ...row, o.id);
        o.dirty = false;
      }
    });
  }
  // The flights over by `before` go into the heatmap of the day they ended. How many it did.
  function count(before) {
    const rows = db.all('SELECT id, src, end_at, data FROM tracks WHERE counted = 0 AND end_at < ? LIMIT ?', before, CHUNK.count), days = new Map();
    for (const r of rows) {
      const key = `${dayOf(r.end_at)}\n${r.src}`;
      if (!days.has(key)) days.set(key, new Map());
      addFlight(days.get(key), unpack(r.data));
    }
    if (rows.length) db.tx(() => {
      for (const [key, cells] of days) heat.add(...key.split('\n'), cells);
      for (const r of rows) db.run('UPDATE tracks SET counted = 1 WHERE id = ?', r.id);
    });
    return rows.length;
  }
  async function countAll(before) { while (count(before)) await breathe(); }

  // Saves what is in progress and lets go of the flights that are over by `before`.
  function settle(before = clock() - FLIGHT_MS) {
    save();
    for (const [key, o] of open) if (lastOf(o) < before) open.delete(key);
  }

  // --- making room ---
  // Repeats step(), which returns how many rows it did, until it finds none or the time is up.
  async function work(step) {
    const end = clock() + workMs;
    let tracks = 0, more = true;
    while (more && clock() < end) {
      const n = step();
      tracks += n;
      more = n > 0;
      await breathe();
    }
    return { tracks, more };
  }
  async function shrink() {
    while (db.get('PRAGMA freelist_count').freelist_count > 0) { db.exec(`PRAGMA incremental_vacuum(${CHUNK.pages})`); await breathe(); }
    db.get('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  const total = (from, to) => db.get('SELECT count(*) AS tracks, coalesce(sum(points), 0) AS points, coalesce(sum(bytes), 0) AS bytes, coalesce(sum(compacted), 0) AS compacted FROM tracks WHERE end_at >= ? AND end_at < ?', from, to);
  const fine = (before) => db.get('SELECT count(*) AS tracks, coalesce(sum(bytes), 0) AS bytes FROM tracks WHERE end_at < ? AND compacted = 0', before);

  let timer = null, counting = false, closed = false;
  async function tick() {
    settle();
    if (counting) return;
    counting = true;
    // The first time, on tracks from before there was a heatmap, this takes a while.
    try { while (!closed && count(clock() - FLIGHT_MS)) await breathe(); } catch (e) { console.warn('tracks: counting for the heatmap:', e.message); } finally { counting = false; }
  }
  return {
    observe, save, settle, countAll,
    start() { timer ??= setInterval(tick, SAVE_MS); tick(); },
    stop() { closed = true; clearInterval(timer); timer = null; save(); db.close(); },

    // The latest ones first, at most `limit`; more: there are others. data: core/tracks.js unpackText.
    list({ since = 0, until = 8.64e15, src = null, hex = null, limit = TRACKS_MAX }) {
      save();
      const only = [...(src ? [['src = ?', src]] : []), ...(hex ? [['hex = ?', hex.toLowerCase()]] : [])];
      const rows = db.all(`SELECT id, src, own, hex, callsign, registration, type, start_at, end_at, points, data FROM tracks
        WHERE end_at >= ? AND start_at <= ?${only.map(([w]) => ` AND ${w}`).join('')} ORDER BY end_at DESC LIMIT ?`, since, until, ...only.map(([, v]) => v), limit + 1);
      return {
        more: rows.length > limit,
        tracks: rows.slice(0, limit).map(({ start_at, end_at, own, data, ...r }) => ({ ...r, own: !!own, from: start_at, to: end_at, data: Buffer.from(data).toString('base64') })),
      };
    },

    // How many flights went over each square: core/heat.js unpackCells. Those of the last quarter of an hour are not in yet.
    heat: ({ days, now = clock(), src = null }) => ({ since: heat.since(), sources: heat.sources(), cells: heat.read({ days, now, src }) }),

    // What there is, by age. before: also what is older than that, and about how much compacting it would free.
    usage({ before = null, now = clock() } = {}) {
      save();
      const { pages, size } = db.get('SELECT (SELECT page_count FROM pragma_page_count) AS pages, (SELECT page_size FROM pragma_page_size) AS size');
      const ages = AGES.map(({ key, from, to }) => ({ key, ...total(now - to * DAY_MS, from ? now - from * DAY_MS : 8.64e15) }));
      const out = { disk: pages * size, heat: heat.bytes(), oldest: db.get('SELECT min(end_at) AS t FROM tracks').t, ages };
      if (before == null) return out;
      const left = fine(before);
      // The biggest ones for sure, a few hours of circling weigh as much as hundreds of straight flights, and
      // of the rest every so-many-th.
      const big = db.all('SELECT id FROM tracks WHERE end_at < ? AND compacted = 0 ORDER BY bytes DESC LIMIT ?', before, SAMPLE), skip = new Set(big.map((r) => r.id));
      const rest = db.all('SELECT id FROM (SELECT id, row_number() OVER (ORDER BY end_at) AS n FROM tracks WHERE end_at < ? AND compacted = 0) WHERE n % ? = 0', before, Math.max(1, Math.floor(left.tracks / SAMPLE))).filter((r) => !skip.has(r.id));
      const look = (ids) => ids.reduce((s, { id }) => { const { data } = db.get('SELECT data FROM tracks WHERE id = ?', id), n = pack(compact(unpack(data))).length; return { was: s.was + data.length, saved: s.saved + data.length - n }; }, { was: 0, saved: 0 });
      const top = look(big), some = look(rest);
      return { ...out, older: { ...total(0, before), fine: left.tracks, saves: Math.round(top.saved + (some.was ? (left.bytes - top.was) * (some.saved / some.was) : 0)) } };
    },

    // Both work on the tracks that ended before `before`, for a while: { tracks (done now), more (ask again) }.
    // They go into the heatmap first, which stays.
    async compact(before) {
      settle(before);
      await countAll(before);
      const done = await work(() => {
        const rows = db.all('SELECT id, data FROM tracks WHERE end_at < ? AND compacted = 0 LIMIT ?', before, CHUNK.compact);
        db.tx(() => { for (const r of rows) { const points = compact(unpack(r.data)), data = pack(points); db.run('UPDATE tracks SET compacted = 1, points = ?, bytes = ?, data = ? WHERE id = ?', points.length, data.length, data, r.id); } });
        return rows.length;
      });
      if (!done.more) await shrink();
      return done;
    },
    async remove(before) {
      settle(before);
      await countAll(before);
      const done = await work(() => Number(db.run('DELETE FROM tracks WHERE id IN (SELECT id FROM tracks WHERE end_at < ? LIMIT ?)', before, CHUNK.remove).changes));
      if (!done.more) await shrink();
      return done;
    },
  };
}
