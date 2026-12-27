// Where you stand. Home is config.json's location, the server's station; a device can stand
// somewhere else (settings.place): its own position (GPS) or a place picked on the map or typed.
// Near home the server's feed already covers it and only the geometry moves here; further away
// the server watches that place on its own (server/visits.js) and nothing is recorded there.
import { distance } from '../core/geo.js';
import { AT_HOME_M } from '../core/seen-place.js';

const NM = 1852;

export const MOVED_M = 100;        // a new GPS position is taken only past this, so the horizon isn't rebuilt on jitter
export const GOOD_ACCURACY_M = 200; // a position less sure than this is shown as approximate and not used on its own

// The distance within which home's feed serves a place (server/config.js sends it).
const nearHomeM = (config) => (config.nearHomeNm ?? config.radiusNm / 4) * NM;

// config: GET /api/config. place: settings.place, { kind: 'device' | 'picked', lat, lon } or null.
// eyeHeightM: settings.eyeHeightM, or null for config's. Returns the config the scene draws from,
// with `where`: { atHome, away, dist (m from home) } and `query`: { lat, lon } for the server when
// away, else null.
export function standing(config, place, eyeHeightM = null) {
  const home = config.location;
  const eye = typeof eyeHeightM === 'number' && Number.isFinite(eyeHeightM) && eyeHeightM >= 0 && eyeHeightM <= 500 ? eyeHeightM : home.eyeHeightM;
  const p = place && typeof place === 'object' && typeof place.lat === 'number' && typeof place.lon === 'number'
    && Number.isFinite(place.lat) && Number.isFinite(place.lon) && Math.abs(place.lat) <= 90 && Math.abs(place.lon) <= 180 ? place : null;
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

// What changes the scene: it is started again when this does.
export const sceneKey = (c) => [c.location.lat, c.location.lon, c.location.eyeHeightM, c.query?.lat ?? ''].join('|');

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

// This device's position, once. Resolves { lat, lon, accuracy (m) }; rejects with a message to show.
// Desktops answer from Wi-Fi or the IP address, often kilometres off: accuracy says how sure it is.
// maximumAge: ms, an older position than this is not good enough.
export function locate(geo = globalThis.navigator?.geolocation, { secure = globalThis.isSecureContext, maximumAge = 60000 } = {}) {
  if (!geo) return Promise.reject(new Error('This browser cannot tell where it is.'));
  if (secure === false) return Promise.reject(new Error('Your location needs the app opened over HTTPS.'));
  return new Promise((resolve, reject) => geo.getCurrentPosition(
    (p) => {
      last = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, at: p.timestamp };
      resolve({ lat: last.lat, lon: last.lon, accuracy: Math.round(last.accuracy) });
    },
    (e) => reject(new Error(e.code === 1 ? 'Your location was not allowed. Your browser settings can change that.' : 'Your location could not be found just now.')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge },
  ));
}
let last = null;

// The last position this device gave, { lat, lon, accuracy (m), at (epoch ms) }, or null.
export const lastFix = () => last;
// Whether asking for the position now brings up no question. iOS says 'prompt' even once it was allowed for this visit.
export const mayLocate = async (nav = globalThis.navigator) =>
  !!last || (await nav?.permissions?.query({ name: 'geolocation' }).catch(() => null))?.state === 'granted';

// Keeps lastFix() fresh while a plane can be marked as spotted, so the mark itself asks for nothing.
// Never brings up a question. Returns stop().
const REFRESH_MS = 8000;
export function keepLocating() {
  let stopped = false, timer = null;
  (async function again() {
    if (stopped) return;
    if (!document.hidden && await mayLocate()) await locate(undefined, { maximumAge: 0 }).catch(() => {});
    if (!stopped) timer = setTimeout(again, REFRESH_MS);
  })();
  return () => { stopped = true; clearTimeout(timer); };
}

// A fresh GPS fix for a device that follows its own position: the place to keep, or null to keep
// the old one (not sure enough, or not moved far enough to be worth a new horizon).
export function nextDevicePlace(old, fix, now = Date.now()) {
  if (fix.accuracy > GOOD_ACCURACY_M) return null;
  if (old && distance(old, fix) < Math.max(MOVED_M, fix.accuracy)) return null;
  return { kind: 'device', lat: round(fix.lat), lon: round(fix.lon), accuracy: fix.accuracy, at: now };
}

// "2.4 km from home", "310 km from home".
export function fromHomeText(m) {
  if (m < 1000) return `${Math.round(m / 10) * 10} m from home`;
  return `${m < 10000 ? (m / 1000).toFixed(1) : Math.round(m / 1000)} km from home`;
}
