// Aircraft feed shared by every open browser: the server polls each source once and serves the
// merged list at /api/aircraft (server/index.js in production, a Vite middleware in dev).
// Sources (server/sources/) are listed in config.json. Per aircraft the fresher position wins and,
// on a tie, the source listed first, so with your receiver first adsb.lol only fills in what your
// antenna doesn't hear.
import { NM } from '../core/geo.js';
import { fromHome } from './aircraft.js';
import { apart } from '../core/compare.js';

const STALE_MS = 60000; // positions and receptions older than this are dropped
const CAN = { frames: false, reception: false, stats: false }; // server/sources/index.js
const SECTORS = 12; // coverage: furthest position heard per 30° of bearing
const METAR_MS = 5 * 60000; // METARs come every 30 min
// Airports found from OurAirports data: cheap once loaded (the files are re-read only when a
// monthly refresh changed them), and soon retried when the first download failed.
const AIRPORT_DATA_MS = 10 * 60000;
const MAX_RANGE_M = 650000; // beyond 1090 MHz line of sight: a bad decode, kept out of the coverage plot

// lists: one aircraft list per source, highest priority first.
export function merge(lists, { location, radiusNm }, now = Date.now()) {
  const byHex = new Map();
  for (const list of lists) for (const a of list) {
    const had = byHex.get(a.hex);
    if (!had || a.pos_at > had.pos_at) byHex.set(a.hex, a);
  }
  return [...byHex.values()].filter((a) => now - a.pos_at < STALE_MS && fromHome(location, a.lat, a.lon).dist < radiusNm * NM);
}

// area: { location, radiusNm }; sources: see server/sources/index.js; airports: server/airports.js.
// observers: called with (aircraft, source, now) after every successful pull (pass history, daily
// summary). onPull: called after every pull, also a failed one, with { source, now, error, aircraft,
// reception, stats }. coverage: saved coverage per own source id. isWatched: whether a browser is looking;
// sources with whenIdle 'pause' only poll while it says yes.
export function createFeed({ area, sources, airports, observers = [], onPull = () => {}, coverage = {}, isWatched = () => true }) {
  const state = new Map(sources.map((s) => [s.id, {
    list: [], reception: [], known: new Set(), at: 0, error: null, msgRate: null, backoffMs: 0, until: 0,
    coverage: s.own ? Array.from({ length: SECTORS }, (_, i) => coverage[s.id]?.[i] ?? 0) : null,
  }]));
  const listeners = new Set();
  const changed = () => { for (const fn of listeners) fn(); };

  async function pull(source) {
    const st = state.get(source.id);
    const tell = (what) => { try { onPull({ source, now: Date.now(), error: null, ...what }); } catch (e) { console.warn(`feed ${source.id} onPull:`, e); } };
    try {
      const { aircraft, stats, reception = [] } = await source.pull();
      if (st.error) console.warn(`feed ${source.id}: back`);
      const known = new Set();
      for (const a of aircraft) known.add(a.hex);
      for (const r of reception) known.add(r.hex);
      Object.assign(st, { list: aircraft, reception, known, at: Date.now(), error: null, backoffMs: 0, until: 0 });
      if (stats) st.msgRate = stats.msgRate ?? null;
      tell({ aircraft, reception, stats });
      airports?.observe(aircraft);
      if (st.coverage) for (const a of aircraft) {
        const { dist, bearing } = fromHome(area.location, a.lat, a.lon), i = Math.floor(bearing / (360 / SECTORS));
        if (dist < MAX_RANGE_M) st.coverage[i] = Math.max(st.coverage[i], dist);
      }
      for (const fn of observers) {
        try { fn(aircraft, source, st.at); } catch (e) { console.warn(`feed ${source.id} observer:`, e); }
      }
    } catch (e) {
      if (st.error !== e.message) console.warn(`feed ${source.id}:`, e.message); // once per failure, not every poll
      st.error = e.message;
      tell({ error: e.message });
      // Rate limited: wait as told, or back off doubling from 30 s to 10 min, instead of the usual interval.
      if (e.status === 429) {
        st.backoffMs = e.retryAfterMs ?? Math.min(Math.max(st.backoffMs * 2, 30000), 600000);
        st.until = Date.now() + st.backoffMs;
      }
    }
    changed();
  }

  // Sequential loops: a slow upstream delays its next request instead of piling them up.
  const timers = new Set();
  let running = false;
  function loop(fn, ms) {
    if (!running) return;
    fn().catch((e) => console.warn('feed:', e.message)).finally(() => {
      if (!running) return;
      const id = setTimeout(() => { timers.delete(id); loop(fn, ms); }, typeof ms === 'function' ? ms() : ms);
      timers.add(id);
    });
  }
  // One step of a source's loop: pull unless paused (nobody watching) or backing off. A paused
  // source checks again every second, so it resumes promptly once a browser opens.
  function step(source) {
    const st = state.get(source.id);
    st.wait = source.intervalMs;
    if (Date.now() < st.until) st.wait = Math.min(st.until - Date.now(), 1000);
    else if (source.whenIdle === 'pause' && !isWatched()) st.wait = Math.min(source.intervalMs, 1000);
    else return pull(source);
    return Promise.resolve();
  }

  // error: why the latest pull failed, null once one succeeds again; at: the last success.
  function status(s, now) {
    const st = state.get(s.id);
    return {
      id: s.id, kind: s.kind, own: s.own, ...(s.simulated && { simulated: true }), at: st.at, error: st.error,
      count: merge([st.list], area, now).length,
      ...(s.own && { msgRate: st.msgRate, coverage: st.coverage }),
    };
  }
  const heard = (s, now) => state.get(s.id).reception.filter((r) => now - r.heardAt < STALE_MS);

  return {
    start() {
      if (running) return;
      running = true;
      for (const s of sources) loop(() => step(s), () => state.get(s.id).wait);
      if (airports) {
        loop(airports.update, AIRPORT_DATA_MS);
        loop(airports.pullMetars, METAR_MS);
      }
    },
    stop() {
      running = false;
      for (const id of timers) clearTimeout(id);
      timers.clear();
    },
    onChange: (fn) => (listeners.add(fn), () => listeners.delete(fn)), // after every pull
    refresh: () => Promise.all(sources.map(pull)), // every source once, now (tests)
    // ICAO addresses that `sourceId`'s aircraft.json currently knows about (for verifying DF0/4/5/16/20/21).
    known: (sourceId) => state.get(sourceId)?.known ?? new Set(),
    snapshot(now = Date.now()) {
      return {
        now,
        ac: merge(sources.map((s) => state.get(s.id).list), area, now),
        sources: sources.map((s) => status(s, now)),
        airports: airports?.summary(now) ?? [],
      };
    },
    // The sources themselves: what each can do, how often it is asked and how it is doing. heard: the
    // aircraft its antenna hears, near or far; unplaced: those of them without a position. Both null
    // for a source that does not say how it hears.
    sources: (now = Date.now()) => sources.map((s) => {
      const can = { ...CAN, ...s.can }, all = can.reception ? heard(s, now) : null;
      return { ...status(s, now), simulated: !!s.simulated, can, intervalMs: s.intervalMs, whenIdle: s.whenIdle ?? 'poll',
        heard: all?.length ?? null, unplaced: all?.filter((r) => r.posAt == null).length ?? null };
    }),
    // Every aircraft as each source has it, before they are merged: { hex, callsign, registration, type,
    // from (the source the sky draws it from, null when it is not drawn), at (its newest aircraft record,
    // null without a position), apart (m between the two newest positions, core/compare.js), by }.
    // by: per source id that has it { posAt, heardAt, lat, lon, alt, gs, track, level, messages, via },
    // null for what that source does not say.
    compare(now = Date.now()) {
      const planes = new Map(), drawn = new Map(merge(sources.map((s) => state.get(s.id).list), area, now).map((a) => [a.hex, a.src]));
      const cell = (hex, id) => {
        if (!planes.has(hex)) planes.set(hex, { hex, callsign: null, registration: null, type: null, from: drawn.get(hex) ?? null, records: [], by: {} });
        const p = planes.get(hex);
        p.by[id] ??= { posAt: null, heardAt: null, lat: null, lon: null, alt: null, gs: null, track: null, level: null, messages: null, via: null };
        return [p, p.by[id]];
      };
      for (const s of sources) {
        for (const r of heard(s, now)) {
          const [p, c] = cell(r.hex, s.id);
          p.callsign ??= r.callsign;
          Object.assign(c, { heardAt: r.heardAt, level: r.level, messages: r.messages, via: r.via });
        }
        for (const a of state.get(s.id).list) {
          if (now - a.pos_at >= STALE_MS) continue;
          const [p, c] = cell(a.hex, s.id);
          p.callsign ??= a.flight?.trim() || null; p.registration ??= a.r ?? null; p.type ??= a.t ?? null;
          Object.assign(c, { posAt: a.pos_at, lat: a.lat, lon: a.lon, alt: a.alt_baro ?? a.alt_geom ?? null, gs: a.gs ?? null, track: a.track ?? null });
          p.records.push(a);
        }
      }
      return [...planes.values()].map(({ records, ...p }) => {
        const [first, second] = records.sort((a, b) => b.pos_at - a.pos_at);
        const at = records.find((a) => a.src === p.from) ?? first ?? null;
        return { ...p, at, apart: second ? apart(second, first) : null };
      });
    },
  };
}
