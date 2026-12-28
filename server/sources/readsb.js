// Your own receiver: anything serving readsb-format aircraft.json. That's readsb, tar1090 and
// ultrafeeder (at /data/aircraft.json) and dump1090-fa. `url` is either that base URL or the full
// URL of the json file; `path` reads a file some setups write to disk (e.g. /run/readsb/aircraft.json).
// The message rate comes from stats.json next to it, unless `stats` is false or names another file.
import { readFile } from 'node:fs/promises';
import { getJson, honest, normalize, reception } from '../aircraft.js';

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

const read = (where) => (/^https?:\/\//.test(where) ? getJson(where) : readFile(where, 'utf8').then(JSON.parse));

export function readsb(def) {
  const where = aircraftLocation(def), statsWhere = statsLocation(def);
  let msgRate = null, statsAt = -Infinity, statsError = null;
  return {
    id: def.id, kind: 'readsb', own: def.own, simulated: !!def.simulated, intervalMs: def.intervalMs, whenIdle: def.whenIdle,
    can: { frames: false, reception: def.own, stats: !!statsWhere },
    async pull(now = Date.now()) {
      const list = honest(await read(where), def), aircraft = normalize(list, def.id);
      if (statsWhere && now - statsAt >= STATS_MS) {
        statsAt = now;
        try {
          const stats = await read(statsWhere);
          msgRate = stats.last1min?.messages != null ? stats.last1min.messages / 60 : null;
          statsError = null;
        } catch (e) {
          // Optional: say so once, not every 10 s, and keep the aircraft coming.
          if (statsError !== e.message) console.warn(`feed ${def.id}: no message rate (${e.message})`);
          statsError = e.message;
          msgRate = null;
        }
      }
      return { aircraft, stats: { msgRate }, ...(def.own && { reception: reception(list) }) };
    },
  };
}
