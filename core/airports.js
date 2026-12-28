// Runways as both maps draw them. An airport is as GET /api/aircraft gives it (server/airports.js):
// `runways` are the runway ends { id, lat, lon, hdg }, `landing` and `departing` the ends in use now.
import { along } from './geo.js';

export const airportCode = (a) => a.iata ?? a.icao ?? a.name;

// Runway end id -> 'landing' or 'departing'.
export function endsInUse(airport) {
  const used = new Map();
  for (const kind of ['landing', 'departing']) for (const { id } of airport[kind] ?? []) used.set(id, kind);
  return used;
}

// Each runway once: [{ a, b, inUse }], a and b { lat, lon }. The other end is the one facing the
// opposite way, nearest; a runway with only one end known is drawn 2.5 km long.
const ALONE_M = 2500;
export function runwayStrips(airport) {
  const ends = airport.runways ?? [], used = endsInUse(airport), done = new Set(), strips = [];
  for (const a of ends) {
    if (done.has(a.id)) continue;
    const b = ends.filter((x) => x !== a && Math.abs(((x.hdg - a.hdg + 540) % 360) - 180) > 170)
      .sort((x, y) => Math.hypot(x.lat - a.lat, x.lon - a.lon) - Math.hypot(y.lat - a.lat, y.lon - a.lon))[0];
    done.add(a.id);
    if (b) done.add(b.id);
    strips.push({ a, b: b ?? along(a.lat, a.lon, a.hdg, ALONE_M), inUse: used.has(a.id) || (!!b && used.has(b.id)) });
  }
  return strips;
}

// The middle of its runways, or null without any.
export function airportMiddle(airport) {
  const ends = airport.runways ?? [], mean = (k) => ends.reduce((s, x) => s + x[k], 0) / ends.length;
  return ends.length ? { lat: mean('lat'), lon: mean('lon') } : null;
}
