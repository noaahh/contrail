// Where you stand. Home is config.json's location, the server's station; a device can stand
// somewhere else: its own position or a place picked on the map or typed. Near home the server's
// feed already covers it and only the geometry moves; further away the server watches that place on
// its own (server/visits.js) and nothing is recorded there.
// The phone app uses this. The web app still has the same functions in src/place.js; place.test.js
// checks that they agree.
const R = 6371000, RAD = Math.PI / 180, NM = 1852;

export const AT_HOME_M = 100;      // closer than this is home: its height, blocked sky and history

// Great-circle distance in metres: places can be a continent apart.
export function distance(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// The distance within which home's feed serves a place (server/config.js sends it).
const nearHomeM = (config) => (config.nearHomeNm ?? config.radiusNm / 4) * NM;
const finite = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

// config: GET /api/config. place: { lat, lon } or null for home. eyeHeightM: this device's, or null
// for config's. Returns the config to draw from, with `where`: { atHome, away, dist (m from home) }
// and `query`: { lat, lon } for the server when away, else null.
export function standing(config, place, eyeHeightM = null) {
  const home = config.location, eye = finite(eyeHeightM, 0, 500) ? eyeHeightM : home.eyeHeightM;
  const p = place && typeof place === 'object' && finite(place.lat, -90, 90) && finite(place.lon, -180, 180) ? place : null;
  const dist = p ? distance(home, p) : 0;
  const atHome = dist < AT_HOME_M, away = dist > nearHomeM(config);
  return {
    ...config,
    location: atHome ? { ...home, eyeHeightM: eye } : { lat: p.lat, lon: p.lon, alt: null, eyeHeightM: eye },
    // The houses and trees in `blocked` stand around home; elsewhere the sky is open.
    blocked: atHome ? config.blocked : [],
    // Away, the airports come from the server's watch of that place.
    airports: away ? [] : config.airports,
    where: { atHome, away, dist: Math.round(dist) },
    query: away ? { lat: round(p.lat), lon: round(p.lon) } : null,
  };
}

const round = (v) => Math.round(v * 1e5) / 1e5; // about a metre: enough, and the URL stays short

// "47.3779, 8.5403", "47.3779 8.5403", "47.3779° N, 8.5403° E", "-33.86,151.21", or a link with
// "@lat,lon" (Google Maps) or "lat=..&lon=.." (OpenStreetMap). { lat, lon } or null.
export function parseCoords(text) {
  const s = String(text ?? '').trim();
  const at = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (at) return valid(+at[1], +at[2]);
  const q = s.match(/[?&#]mlat=(-?[\d.]+)&mlon=(-?[\d.]+)/) ?? s.match(/[?&#](?:lat|mlat)=(-?[\d.]+)&(?:lon|lng|mlon)=(-?[\d.]+)/);
  if (q) return valid(+q[1], +q[2]);
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*°?\s*([NSns])?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EWew])?$/);
  if (!m) return null;
  const lat = +m[1] * (/s/i.test(m[2] ?? '') ? -1 : 1), lon = +m[3] * (/w/i.test(m[4] ?? '') ? -1 : 1);
  return valid(lat, lon);
}
const valid = (lat, lon) => (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null);
