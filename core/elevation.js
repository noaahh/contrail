// Elevation tiles in Terrarium encoding (Mapterhorn by default, see server/config.js `elevation`):
// which tiles cover a place and heights from their pixels. Decoding them is up to the platform
// (src/decode-tile.js in the browser, server/horizon.js on the server).
import { R_EARTH as R } from './geo.js';

const RAD = Math.PI / 180;
export const tileUrl = (template, z, x, y) => template.replace('{z}', z).replace('{x}', x).replace('{y}', y);

// Web mercator tile at level z under (lon, lat), and the fractional position inside it.
export function tileAt(lon, lat, z) {
  const n = 2 ** z, fx = ((lon + 180) / 360) * n;
  const fy = ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * n;
  const x = Math.min(Math.floor(fx), n - 1), y = Math.min(Math.max(Math.floor(fy), 0), n - 1);
  return { x, y, u: fx - x, v: fy - y };
}

// Height at pixel coordinates (px, py) in a size x size tile, pixel centres at whole numbers.
// Bilinear inside; within the half pixel along the edge, extended from the two nearest pixels.
export function sampleAt(h, size, px, py) {
  const i = Math.min(Math.max(Math.floor(px), 0), size - 2), u = px - i;
  const j = Math.min(Math.max(Math.floor(py), 0), size - 2), v = py - j;
  const r = j * size + i;
  return (1 - v) * ((1 - u) * h[r] + u * h[r + 1]) + v * ((1 - u) * h[r + size] + u * h[r + size + 1]);
}

// The tiles at level z covering a circle of radiusM around (lat, lon).
export function tilesAround(lat, lon, radiusM, z) {
  const dLat = radiusM / R / RAD, dLon = radiusM / (R * Math.cos(lat * RAD)) / RAD;
  const nw = tileAt(lon - dLon, Math.min(85, lat + dLat), z), se = tileAt(lon + dLon, Math.max(-85, lat - dLat), z);
  const out = [];
  for (let x = nw.x; x <= se.x; x++) for (let y = nw.y; y <= se.y; y++) out.push({ z, x, y });
  return out;
}

// Decoded tiles by "z/x/y" -> height (above the source's datum) at a point, from the finest of
// `levels` that has it. NaN where none does.
export function createSampler(tiles, levels) {
  // The last tile looked up per level: a ray stays in one tile for many samples, so most skip the key.
  const last = {};
  return (lat, lon, z0 = levels[0]) => {
    for (const z of levels) {
      if (z > z0) continue;
      const t = tileAt(lon, lat, z);
      let c = last[z];
      if (c?.x !== t.x || c.y !== t.y) c = last[z] = { x: t.x, y: t.y, d: tiles.get(`${z}/${t.x}/${t.y}`) };
      const d = c.d;
      if (d) return sampleAt(d.heights, d.size, t.u * d.size - 0.5, t.v * d.size - 0.5);
    }
    return NaN;
  };
}
