// The map view's geometry: web mercator with 512 px tiles, the convention MapLibre uses, so the
// planes drawn here sit exactly on the basemap's streets. North up; zoom is fractional.
const RAD = Math.PI / 180, TILE = 512, R = 6378137;

export const worldX = (lon, z) => ((lon + 180) / 360) * TILE * 2 ** z;
export const worldY = (lat, z) => ((1 - Math.asinh(Math.tan(Math.max(-85.05, Math.min(85.05, lat)) * RAD)) / Math.PI) / 2) * TILE * 2 ** z;
const lonOf = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (TILE * 2 ** z))) ) / RAD;

// view: { lat, lon, zoom, width, height }
export function toScreen(view, lat, lon, out = {}) {
  out.x = view.width / 2 + worldX(lon, view.zoom) - worldX(view.lon, view.zoom);
  out.y = view.height / 2 + worldY(lat, view.zoom) - worldY(view.lat, view.zoom);
  return out;
}
export function fromScreen(view, x, y) {
  return {
    lon: lonOf(worldX(view.lon, view.zoom) + x - view.width / 2, view.zoom),
    lat: latOf(worldY(view.lat, view.zoom) + y - view.height / 2, view.zoom),
  };
}

// Ground metres per CSS pixel at a latitude.
export const metresPerPx = (lat, zoom) => (2 * Math.PI * R * Math.cos(lat * RAD)) / (TILE * 2 ** zoom);
// The zoom at which rangeM from the centre reaches px pixels.
export const zoomFor = (rangeM, px, lat) => Math.log2((2 * Math.PI * R * Math.cos(lat * RAD) * px) / (TILE * rangeM));

// Keep the centre where the pointer is while zooming by factor (> 1 zooms in) about (x, y).
export function zoomAbout(view, factor, x, y, min = 3, max = 16) {
  const at = fromScreen(view, x, y), zoom = Math.max(min, Math.min(max, view.zoom + Math.log2(factor)));
  const moved = { ...view, zoom };
  const p = toScreen(moved, at.lat, at.lon);
  return { ...moved, ...fromScreen(moved, moved.width / 2 + p.x - x, moved.height / 2 + p.y - y) };
}

// Range rings for a radius in metres on screen: 1, 2, 5 steps, at most `max` of them.
export function rings(maxM, max = 4) {
  const steps = [];
  for (const e of [100, 1000, 10000, 100000]) for (const m of [1, 2, 5]) steps.push(m * e);
  const step = steps.find((s) => maxM / s <= max) ?? 500000;
  const out = [];
  for (let r = step; r <= maxM; r += step) out.push(r);
  return out;
}
export const ringLabel = (m) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
