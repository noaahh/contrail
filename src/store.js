// The one channel between the drawn sky (scene.js) and the React overlay. The scene pushes
// snapshots in and fills `actions`; React reads slices with useSyncExternalStore. Kept apart
// from scene.js so the UI can render before the scene has started.
import { finite, isObj } from '../core/check.js';

const SETTINGS_KEY = 'plane-gazing:settings';
const DEFAULTS = {
  landmarks: [],   // names and compass bearings on this device's home skyline
  minElev: 10,      // deg: lower passes are hidden by trees and houses anyway
  ambient: true,    // when left alone, the view turns to the next plane over you
  lowPower: false,  // 30 fps, fewer pixels
  orient: false,    // aim the home view with the phone's compass
  headingOffset: 0, // deg: compass calibration, phones are often off by 5-20°
  buzz: false,      // Outside: vibrate a minute before the closest approach
  place: null,      // where this device stands, place.js: null (home) or { kind: 'device' | 'picked', lat, lon }
  eyeHeightM: null, // m above the ground here; null: config.json's
  strip: true,      // the horizon under the map, on a desk
};
const cleanPlace = (p) => {
  if (!isObj(p) || (p.kind !== 'device' && p.kind !== 'picked')) return null;
  if (!finite(p.lat, -90, 90) || !finite(p.lon, -180, 180)) return null;
  return {
    kind: p.kind, lat: p.lat, lon: p.lon,
    ...(finite(p.accuracy, 0, Infinity) && { accuracy: p.accuracy }),
    ...(finite(p.at, 0, Infinity) && { at: p.at }),
  };
};
const cleanLandmarks = (list) => (Array.isArray(list) ? list
  .filter((p) => isObj(p) && typeof p.name === 'string' && p.name.trim() && typeof p.bearing === 'number' && Number.isFinite(p.bearing))
  .map((p) => ({ name: p.name.trim(), bearing: ((p.bearing % 360) + 360) % 360 })) : []);

// Keeps valid fields from older or partial stored settings and drops corrupt ones back to defaults.
export function parseSettings(raw, fallback = DEFAULTS) {
  let v = raw;
  if (typeof raw === 'string') {
    try { v = JSON.parse(raw); } catch { return { ...fallback }; }
  }
  if (!isObj(v)) return { ...fallback };
  return {
    landmarks: cleanLandmarks(v.landmarks),
    minElev: finite(v.minElev, 0, 90) ? v.minElev : fallback.minElev,
    ambient: typeof v.ambient === 'boolean' ? v.ambient : fallback.ambient,
    lowPower: typeof v.lowPower === 'boolean' ? v.lowPower : fallback.lowPower,
    orient: typeof v.orient === 'boolean' ? v.orient : fallback.orient,
    headingOffset: finite(v.headingOffset, -180, 180) ? v.headingOffset : fallback.headingOffset,
    buzz: typeof v.buzz === 'boolean' ? v.buzz : fallback.buzz,
    place: cleanPlace(v.place),
    strip: typeof v.strip === 'boolean' ? v.strip : fallback.strip,
    eyeHeightM: finite(v.eyeHeightM, 0, 500) ? v.eyeHeightM : fallback.eyeHeightM,
  };
}
const load = (key, fallback) => {
  try { return parseSettings(localStorage.getItem(key), fallback); } catch { return { ...fallback }; }
};

// Structural sharing: `next` with every part that equals the matching part of `prev` replaced by
// prev's object, so unchanged rows, airports or settings keep their identity between snapshots and
// React can skip them. Returns prev itself when nothing changed.
export function share(prev, next) {
  if (prev === next) return prev;
  if (typeof prev !== 'object' || typeof next !== 'object' || !prev || !next || Array.isArray(prev) !== Array.isArray(next)) return next;
  if (Array.isArray(next)) {
    let same = prev.length === next.length;
    const out = next.map((v, i) => { const s = share(prev[i], v); if (s !== prev[i]) same = false; return s; });
    return same ? prev : out;
  }
  if (Object.getPrototypeOf(next) !== Object.prototype) return next;
  const keys = Object.keys(next);
  let same = keys.length === Object.keys(prev).length;
  const out = {};
  for (const k of keys) {
    out[k] = share(prev[k], next[k]);
    if (out[k] !== prev[k] || !(k in prev)) same = false;
  }
  return same ? prev : out;
}

let snap = {
  mode: 'home', ready: false, error: null, feedError: null, status: null, passes: [], sky: [], selected: null, selectedHex: null,
  featuredHex: null, // the single pass the phone is showing
  followingHex: null, airports: [], hasAirports: false,
  horizon: 'loading', // 'loading' | 'ready' | 'flat' (no elevation data, drawn flat) | 'none' (switched off)
  skyline: null,  // deg for each degree round, the hills once they are there (core/horizon.js skylineRound)
  around: [],     // on a desk, every plane in your sky: [{ hex, name, az, el, hidden }], degrees
  ahead: null,    // on a desk, the chosen plane's way on (tracker.js ahead), with `at` (epoch ms) its times count from
  pointed: null,  // hex: the plane under the mouse, on the map or in the horizon strip
  flown: null,    // where planes have been, on the map (flown.js): { span, src ('' every source), band (of a heatmap, null: all), one: a recorded pass or null }
  flownInfo: null, // { state: 'loading' | 'ok' | 'failed', count, more, sources: [{ id, own }], since (of a heatmap), version }
  heard: null,     // what your antenna hears, on the map (heard.js): { days, src, measure }
  heardInfo: null, // { state, count, known, sources, src, since, horizon, far, version }
  view: null,     // { heading, pitch, fov (horizontal), off }: degrees, for the radar disc and the recentre control
  pointers: [],   // edge pointers to a relevant plane out of view
  insets: { top: 0, bottom: 0 }, // CSS px of the screen taken by the overlay above and below the sky; rest: bottom with the phone's sheet down
  discRect: null, // { x, y, w, h }: where the radar disc sits, so the compass keeps clear of it
  occupied: [],   // [{ x, y, w, h }]: the overlay's cards and buttons on the sky, kept clear of plane labels
  covered: false, // a sheet or Outside covers the sky: the scene stops idle rendering
  area: 'sky', tab: null, lastTab: null, // area.js: 'sky', 'archive' or 'station', and which page of the Station
  traced: null,   // hex: the plane chosen in the Station, also one without a position
  panel: null,    // 'tonight' | 'collection' | 'menu' | 'outside'
  menuSection: null, exampleLocation: false,
  simulated: false, // the server's planes are made up (bench/receiver.js)
  where: null,    // place.js standing().where, plus nearHomeNm: home, across town or away
  picking: false, // choosing where you stand on the map
  seenAt: null,   // { lat, lon, when, back: mode }: a sighting's place shown on the map, and where to go back to
  logbookLeft: null, // what was open in the logbook when that was asked for, Collection.jsx
  ambient: null,  // { hex, name } while the view is watching a plane by itself (ambient.js)
  push: { state: 'checking', permission: null, alerts: null, offline: false, offer: null }, // alerts to this browser, push.js
  alert: null,    // the tapped alert: { id, state, pass, label }, home-alert.js
  standIn: null,  // { place, minElev }: where the sky is shown from while looking into that alert, instead of settings.place
  homeTimeZone: null, // home's, for the times of what happened there
  station: null,  // home, { lat, lon }: config.json's location; null while not known or still the example
  sun: null, home: null,
  settings: load(SETTINGS_KEY, DEFAULTS),
};
const subs = new Set();

export const store = {
  get: () => snap,
  subscribe: (fn) => (subs.add(fn), () => subs.delete(fn)),
  // Listeners only hear about changes; a snapshot equal to the last one is dropped.
  set(next) {
    const merged = share(snap, { ...snap, ...next });
    if (merged === snap) return;
    snap = merged;
    subs.forEach((fn) => fn());
  },
};

export function setSetting(key, value) {
  store.set({ settings: { ...snap.settings, [key]: value } });
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(snap.settings)); } catch {}
}

// setMode, recentre, select, lookAt, follow, unfollow, deselect, zoom, setOrientation, mapCentre: filled in by scene.js
export const actions = {};
