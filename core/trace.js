// The Station's Signal page: from the messages of a plane to where it stands in the sky. What it takes
// besides core/mode-s.js, which decodes one message and solves two.
import { bearing, createFrame, distance, FT } from './geo.js';
import { decode, PAIR_MS, solveNear, solvePair } from './mode-s.js';
import { sightOf } from './reception.js';

export const KEEP = 600; // messages in the list
export const KINDS = { position: 'Position', surface: 'Position on the ground', velocity: 'Speed', identity: 'Callsign', altitude: 'Altitude', squawk: 'Squawk', 'all-call': 'Address', status: 'Status', other: 'Other' };
export const GROUPS = { format: 'Format', address: 'Address', payload: 'Content', parity: 'Check' };

// list: decoded messages, oldest first, each with id, t (epoch ms) and level (dBFS). next: from /api/frames.
export function addFrames(list, next, max = KEEP) {
  let id = list.at(-1)?.id ?? 0;
  const out = [...list];
  for (const f of next) { const d = decode(f.hex); if (d) out.push({ ...d, id: ++id, t: f.t, level: f.level, icao: d.icao ?? f.icao }); }
  return out.length > max ? out.slice(-max) : out;
}

const placed = (f) => f?.kind === 'position' && f.position && f.parity === 'ok';
export const latestPosition = (list) => list.findLast(placed) ?? null;

// The other half for a position: the nearest one in time of the other kind from the same plane, the one
// before it if there is one.
export function partnerOf(list, f) {
  if (!placed(f)) return null;
  const fits = list.filter((o) => placed(o) && o.icao === f.icao && o.position.odd !== f.position.odd && Math.abs(o.t - f.t) <= PAIR_MS);
  return fits.findLast((o) => o.id < f.id) ?? fits[0] ?? null;
}

// Where the plane was by message f. how: 'pair' (two messages, from anywhere on earth), 'near' (one, taking the
// spot closest to home) or null when it has no position. home: { lat, lon }.
export function placeOf(list, f, home) {
  if (!placed(f)) return { how: null };
  const other = partnerOf(list, f);
  if (other) {
    const even = f.position.odd ? other : f, odd = f.position.odd ? f : other;
    const s = solvePair(even.position, odd.position, f.position.odd);
    if (s) return { how: 'pair', even, odd, lat: s.lat, lon: s.lon, solution: s, altFt: f.altFt };
  }
  const s = home && solveNear(f.position, home);
  return s ? { how: 'near', lat: s.lat, lon: s.lon, altFt: f.altFt, straddled: !!other } : { how: null };
}

// The two rulers of a pair: every latitude, and every longitude, each message could mean. They only agree at
// one place. Returns { from, to, even: [deg], odd: [deg], at, step: { even, odd } } for each.
export function rulers({ even, odd, lat, lon, solution }) {
  const N = 2 ** 17, latFrom = lat < 0 ? -90 : 0;
  const every = (step, f, from, to) => { const out = []; for (let v = (Math.floor(from / step) - 1 + f) * step; v <= to; v += step) if (v >= from) out.push(v); return out; };
  const ruler = (from, to, n, key) => ({ from, to, step: { even: 360 / n[0], odd: 360 / n[1] }, even: every(360 / n[0], even.position[key] / N, from, to), odd: every(360 / n[1], odd.position[key] / N, from, to) });
  const nl = solution.zonesEven;
  return {
    lat: { ...ruler(latFrom, latFrom + 90, [60, 59], 'lat'), at: lat },
    lon: { ...ruler(Math.round(lon) - 45, Math.round(lon) + 45, [nl, Math.max(1, nl - 1)], 'lon'), at: lon },
  };
}

// From home: { dist, bearing (over the ground), up (m above your eyes, without the curve of the earth), sight
// (core/reception.js sightOf) or null without a height, hidden (behind the skyline) }.
// home: { lat, lon, eye, sea } in m above the ellipsoid, eye: yours, sea: sea level there; skyline: per degree or null.
export function fromHome(home, { lat, lon, altFt }, skyline) {
  const out = { dist: distance(home, { lat, lon }), bearing: bearing(home, { lat, lon }), up: null, sight: null, hidden: null };
  if (altFt == null) return out;
  const alt = altFt * FT + home.sea, sight = sightOf(createFrame(home.lat, home.lon, home.eye), { lat, lon, alt });
  return { ...out, up: alt - home.eye, sight, hidden: skyline ? sight.el < skyline[Math.floor(sight.az) % 360] : null };
}
