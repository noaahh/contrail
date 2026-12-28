// Your own receiver: anything serving readsb-format aircraft.json. That's readsb, tar1090 and
// ultrafeeder (at /data/aircraft.json) and dump1090-fa. `url` is either that base URL or the full
// URL of the json file; `path` reads a file some setups write to disk (e.g. /run/readsb/aircraft.json).
// The message rate and the decoder's load come from stats.json next to it, unless `stats` is false or names another file.
import { readFile } from 'node:fs/promises';
import { getJson, honest, normalize, reception } from '../aircraft.js';
import { createFrames } from '../beast.js';

const STATS_MS = 10000;

export function aircraftLocation({ url, path }) {
  if (path) return path;
  return /\.json(\?|$)/.test(url) ? url : `${url.replace(/\/+$/, '')}/data/aircraft.json`;
}

export function statsLocation(def) {
  if (def.stats === false) return null;
  if (typeof def.stats === 'string') return def.stats;
  const where = aircraftLocation(def);
  return /aircraft\.json(\?.*)?$/.test(where) ? where.replace(/aircraft\.json(\?.*)?$/, 'stats.json') : null;
}

// What the page shows of readsb's stats.json, over its last minute; null for what it does not say.
// noise, signal: dBFS; cpu: % of one core, all of the decoder's threads together.
export function statsOf(json) {
  const m = json.last1min, num = (v) => (Number.isFinite(v) ? v : null), s = m && m.end - m.start;
  const busy = m?.cpu && Object.values(m.cpu).reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0); // ms
  return { msgRate: m?.messages != null ? m.messages / 60 : null, noise: num(m?.local?.noise), signal: num(m?.local?.signal), cpu: busy != null && s > 0 ? busy / s / 10 : null };
}

const NOTHING = { msgRate: null, noise: null, signal: null, cpu: null };
const read = (where) => (/^https?:\/\//.test(where) ? getJson(where) : readFile(where, 'utf8').then(JSON.parse));

export function readsb(def) {
  const where = aircraftLocation(def), statsWhere = statsLocation(def);
  const frames = def.frames ? createFrames({ url: def.frames }) : null;
  let stats = NOTHING, statsAt = -Infinity, statsError = null;
  return {
    id: def.id, kind: 'readsb', own: def.own, simulated: !!def.simulated, intervalMs: def.intervalMs, whenIdle: def.whenIdle,
    can: { frames: !!frames, reception: def.own, stats: !!statsWhere },
    frames,
    async pull(now = Date.now()) {
      const list = honest(await read(where), def), aircraft = normalize(list, def.id);
      if (statsWhere && now - statsAt >= STATS_MS) {
        statsAt = now;
        try {
          stats = statsOf(await read(statsWhere));
          statsError = null;
        } catch (e) {
          // Optional: say so once, not every 10 s, and keep the aircraft coming.
          if (statsError !== e.message) console.warn(`feed ${def.id}: no message rate (${e.message})`);
          statsError = e.message;
          stats = NOTHING;
        }
      }
      return { aircraft, stats, ...(def.own && { reception: reception(list) }) };
    },
  };
}
