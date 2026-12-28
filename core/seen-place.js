// Where you stood when you saw a plane, kept with the sighting: { kind: 'home' }, or
// { kind: 'away', lat, lon } to three decimals, about 100 m. Nothing at all when that is not known:
// it is never worked out from anything but a fresh position of the device. Plain data and words,
// shared by the server, the web app and the phone app.
import { bearing, distance } from './geo.js';
import { direction } from './words.js';

export const AT_HOME_M = 100; // closer than this is home: its height, blocked sky and history
const FRESH_MS = 15000, SURE_M = 100, NEAR_M = 200;

const inRange = (v, max) => typeof v === 'number' && Math.abs(v) <= max;
const round = (v) => Math.round(v * 1000) / 1000 || 0;

// A place from anywhere, checked and rounded, or null.
export function cleanPlace(p) {
  if (p?.kind === 'home') return { kind: 'home' };
  if (p?.kind === 'away' && inRange(p.lat, 90) && inRange(p.lon, 180)) return { kind: 'away', lat: round(p.lat), lon: round(p.lon) };
  return null;
}

// The place to keep with a sighting made now. fix: the device's own position, { lat, lon, accuracy
// (m), at (epoch ms) }, or null. home: the station, or null when none is set. Null when it is not sure.
export function placeFrom(fix, home, now = Date.now()) {
  if (!fix || !(fix.accuracy <= SURE_M) || !(Math.abs(now - fix.at) <= FRESH_MS)) return null;
  return cleanPlace(home && distance(home, fix) < AT_HOME_M ? { kind: 'home' } : { kind: 'away', lat: fix.lat, lon: fix.lon });
}

// "Home", "About 2.4 km north east of home", "Place unknown".
export function placeWords(place, home) {
  if (!place) return 'Place unknown';
  if (place.kind === 'home') return 'Home';
  if (!home) return 'Away from home';
  const m = distance(home, place);
  if (m < NEAR_M) return 'Near home';
  const tenths = Math.round(m / 100) / 10;
  return `About ${tenths < 10 ? tenths.toFixed(1) : Math.round(m / 1000)} km ${direction(bearing(home, place))} of home`;
}

// The same for the sightings of a session, in one line.
export function placesWords(places, home) {
  const known = new Map(places.filter(Boolean).map((p) => [p.kind === 'home' ? 'home' : `${p.lat},${p.lon}`, p]));
  if (!known.size) return placeWords(null);
  const [only] = known.values();
  return `${known.size > 1 ? 'Multiple places' : placeWords(only, home)}${places.every(Boolean) ? '' : ' · some unknown'}`;
}
