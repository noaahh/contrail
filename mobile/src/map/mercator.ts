// Web mercator with 512 pt tiles, the convention MapLibre uses. A copy of src/mercator.js for the
// UI thread, where the plain map's gestures run; mercator.test.ts holds the two together.
// The middle of a view is the middle of what the chrome and the sheet leave free.
export type MapView = { lat: number; lon: number; zoom: number };
export type Frame = { width: number; height: number; top: number; bottom: number };
const RAD = Math.PI / 180, TILE = 512, R = 6378137;
export const ZOOM_MIN = 3, ZOOM_MAX = 16;

const worldX = (lon: number, z: number) => { 'worklet'; return ((lon + 180) / 360) * TILE * 2 ** z; };
const worldY = (lat: number, z: number) => { 'worklet'; return ((1 - Math.asinh(Math.tan(Math.max(-85.05, Math.min(85.05, lat)) * RAD)) / Math.PI) / 2) * TILE * 2 ** z; };
const midY = (f: Frame) => { 'worklet'; return f.top + (f.height - f.top - f.bottom) / 2; };

export function toScreen(v: MapView, f: Frame, lat: number, lon: number): { x: number; y: number } {
  'worklet';
  return { x: f.width / 2 + worldX(lon, v.zoom) - worldX(v.lon, v.zoom), y: midY(f) + worldY(lat, v.zoom) - worldY(v.lat, v.zoom) };
}
export function fromScreen(v: MapView, f: Frame, x: number, y: number): { lat: number; lon: number } {
  'worklet';
  const s = TILE * 2 ** v.zoom, X = worldX(v.lon, v.zoom) + x - f.width / 2, Y = worldY(v.lat, v.zoom) + y - midY(f);
  return { lon: (X / s) * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - (2 * Y) / s))) / RAD };
}
export const metresPerPt = (lat: number, zoom: number) => { 'worklet'; return (2 * Math.PI * R * Math.cos(lat * RAD)) / (TILE * 2 ** zoom); };
export const zoomFor = (rangeM: number, pt: number, lat: number) => { 'worklet'; return Math.log2((2 * Math.PI * R * Math.cos(lat * RAD) * pt) / (TILE * rangeM)); };

// The finger at (x, y) moved by (dx, dy), then a pinch by a factor about the same point.
export function pan(v: MapView, f: Frame, dx: number, dy: number): MapView {
  'worklet';
  return { ...v, ...fromScreen(v, f, f.width / 2 - dx, midY(f) - dy) };
}
export function zoomAbout(v: MapView, f: Frame, factor: number, x: number, y: number): MapView {
  'worklet';
  const at = fromScreen(v, f, x, y), zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, v.zoom + Math.log2(factor)));
  const p = toScreen({ ...v, zoom }, f, at.lat, at.lon);
  return { zoom, ...fromScreen({ ...v, zoom }, f, f.width / 2 + p.x - x, midY(f) + p.y - y) };
}
// The view that shows both points, `pad` inside what is free, never closer than `most`.
export function fitBoth(a: { lat: number; lon: number }, b: { lat: number; lon: number }, f: Frame, pad: number, most: number): MapView {
  'worklet';
  const w = Math.max(40, f.width - 2 * pad), h = Math.max(40, f.height - f.top - f.bottom - 2 * pad);
  const dx = Math.abs(worldX(a.lon, 0) - worldX(b.lon, 0)), dy = Math.abs(worldY(a.lat, 0) - worldY(b.lat, 0));
  const zoom = Math.max(ZOOM_MIN, Math.min(most, Math.log2(w / Math.max(dx, 1e-9)), Math.log2(h / Math.max(dy, 1e-9))));
  const p = toScreen({ ...a, zoom }, f, b.lat, b.lon);
  return { zoom, ...fromScreen({ ...a, zoom }, f, (f.width / 2 + p.x) / 2, (midY(f) + p.y) / 2) };
}
// MapLibre counts from the middle of the whole screen: there and back.
export const outward = (v: MapView, f: Frame): MapView => ({ ...v, ...fromScreen(v, f, f.width / 2, f.height / 2) });
export const inward = (v: MapView, f: Frame): MapView => ({ ...v, ...fromScreen(v, { ...f, top: 0, bottom: 0 }, f.width / 2, midY(f)) });
// Range rings up to maxM: steps of 1, 2 or 5, at most `max` of them.
export function rings(maxM: number, max = 4): number[] {
  const steps = [100, 1000, 10000, 100000].flatMap((e) => [e, 2 * e, 5 * e]), step = steps.find((s) => maxM / s <= max) ?? 500000, out: number[] = [];
  for (let r = step; r <= maxM; r += step) out.push(r);
  return out;
}
export const ringLabel = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
