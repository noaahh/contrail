// Where you stand. Home is config.json's location, the server's station; a device can stand
// somewhere else (settings.place): its own position (GPS) or a place picked on the map or typed.
// Near home the server's feed already covers it and only the geometry moves here; further away
// the server watches that place on its own (server/visits.js) and nothing is recorded there.
import { distance } from '../core/geo.js';
export { parseCoords, standing } from '../core/place.js';

export const MOVED_M = 100;        // a new GPS position is taken only past this, so the horizon isn't rebuilt on jitter
export const GOOD_ACCURACY_M = 200; // a position less sure than this is shown as approximate and not used on its own

const round = (v) => Math.round(v * 1e5) / 1e5; // about a metre: enough, and the URL stays short

// What changes the scene: it is started again when this does.
export const sceneKey = (c) => [c.location.lat, c.location.lon, c.location.eyeHeightM, c.query?.lat ?? ''].join('|');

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
