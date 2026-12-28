// Planes around a place away from home, for a browser whose user stands somewhere else:
// /api/aircraft and /api/stream with ?lat=&lon=. Each place gets its own feed and view, opened by
// server/app.js on the first request and closed once nobody has looked for a while. Places are
// snapped to a 0.1° grid, so people standing near each other share one.
import { NM } from '../core/geo.js';
import { fromHome } from './aircraft.js';

export const MAX_VISITS = 2; // each one polls adsb.lol, which rate-limits per IP
export const VISIT_IDLE_MS = 5 * 60000;

const snap = (v) => Math.round(v * 10) / 10;
const coord = (v) => (v == null || !v.trim() ? NaN : Number(v)); // Number('') is 0

// The place a request asks about, snapped, or null for home: none given, not a place, or within
// nearNm of home (home's feed covers it and the browser works out the bearings itself).
export function placeOf(params, home, nearNm) {
  const lat = coord(params.get('lat')), lon = coord(params.get('lon'));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  if (fromHome(home, lat, lon).dist <= nearNm * NM) return null;
  return { lat: snap(lat), lon: snap(lon) };
}

// open(centre) -> { clients(), lastWatched(now), stop(), ... }, see server/app.js.
export function createVisits({ open, max = MAX_VISITS, idleMs = VISIT_IDLE_MS }) {
  const areas = new Map();
  const drop = (key) => { areas.get(key).stop(); areas.delete(key); };
  return {
    // The area at centre, opened if new. When max are open, the one looked at longest ago without
    // a stream on it makes room; null if every one has a stream.
    get(centre) {
      const key = `${centre.lat},${centre.lon}`;
      let a = areas.get(key);
      if (a) return a;
      if (areas.size >= max) {
        const idle = [...areas].filter(([, x]) => !x.clients()).sort(([, x], [, y]) => x.lastWatched() - y.lastWatched());
        if (!idle.length) return null;
        drop(idle[0][0]);
      }
      areas.set(key, (a = open(centre)));
      return a;
    },
    reap(now = Date.now()) {
      for (const [key, a] of areas) if (!a.clients() && now - a.lastWatched(now) > idleMs) drop(key);
    },
    list: () => [...areas.values()],
    close() { for (const key of [...areas.keys()]) drop(key); },
  };
}
