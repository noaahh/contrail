// The one channel between the drawn sky (scene.js) and the React overlay. The scene pushes
// snapshots in and fills `actions`; React reads slices with useSyncExternalStore. Kept apart
// from scene.js so the UI can render before the scene has started.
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
};
const load = (key, fallback) => {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key)) }; } catch { return fallback; }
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
  view: null,     // { heading, pitch, fov (horizontal), off }: degrees, for the radar disc and the recentre control
  pointers: [],   // edge pointers to a relevant plane out of view
  insets: { top: 0, bottom: 0 }, // CSS px of the screen taken by the overlay above and below the sky; rest: bottom with the phone's sheet down
  discRect: null, // { x, y, w, h }: where the radar disc sits, so the compass keeps clear of it
  occupied: [],   // [{ x, y, w, h }]: the overlay's cards and buttons on the sky, kept clear of plane labels
  covered: false, // a sheet or Outside covers the sky: the scene stops idle rendering
  panel: null,    // 'tonight' | 'collection' | 'menu' | 'outside'
  menuSection: null, exampleLocation: false,
  where: null,    // place.js standing().where, plus nearHomeNm: home, across town or away
  picking: false, // choosing where you stand on the map
  ambient: null,  // { hex, name } while the view is watching a plane by itself (ambient.js)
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
