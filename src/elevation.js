// Elevation tiles in Terrarium encoding (Mapterhorn by default, see server/config.js `elevation`):
// which tiles cover a place, heights from their pixels, and decoding off the main thread.
import { decodeTerrarium } from './terrarium.js';

const RAD = Math.PI / 180, R = 6371000;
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

// Image bytes -> heights. The pixels must come back exactly as stored: one step of red is 256 m.
// Colour management would change them (hence colorSpaceConversion 'none'), and so do browsers
// that add noise to canvas readback against fingerprinting (Brave, ungoogled Chromium builds):
// there the hills come out as spikes. So WebCodecs decodes where it exists, which never touches
// a canvas; otherwise the canvas, checked once for exact readback and despiked if it is not.
export async function decodeTile(buffer) {
  if (typeof ImageDecoder === 'function') {
    try { return await viaImageDecoder(buffer); } catch {}
  }
  const t = await viaCanvas(buffer);
  if (!(canvasExact ??= readsBackExactly())) despike(t.heights, t.size);
  return t;
}

const imageType = (b) => (new Uint8Array(b, 0, 4).join() === '137,80,78,71' ? 'image/png' : 'image/webp');
async function viaImageDecoder(buffer) {
  const dec = new ImageDecoder({ data: buffer, type: imageType(buffer), colorSpaceConversion: 'none' });
  const { image } = await dec.decode();
  try {
    const size = image.codedWidth, rgba = new Uint8Array(size * image.codedHeight * 4);
    await image.copyTo(rgba, { format: 'RGBA' });
    return { heights: decodeTerrarium(rgba), size };
  } finally { image.close(); dec.close(); }
}

let canvas, canvasExact;
const context = (w, h) => {
  canvas ??= typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return canvas.getContext('2d', { willReadFrequently: true });
};
async function viaCanvas(buffer) {
  const bitmap = await createImageBitmap(new Blob([buffer]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const { width, height } = bitmap, ctx = context(width, height);
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { heights: decodeTerrarium(ctx.getImageData(0, 0, width, height).data), size: width };
}

// Does this browser hand back the pixels it was given? Opaque pixels survive a canvas exactly
// unless the browser alters them on purpose.
function readsBackExactly(n = 128) {
  const ctx = context(n, n), img = ctx.createImageData(n, n);
  for (let i = 0; i < img.data.length; i++) img.data[i] = i % 4 === 3 ? 255 : (i * 37 + (i >> 9)) & 255;
  for (let k = 0; k < 3; k++) {
    ctx.putImageData(img, 0, 0);
    const back = ctx.getImageData(0, 0, n, n).data;
    for (let i = 0; i < back.length; i++) if (back[i] !== img.data[i]) return false;
  }
  return true;
}

// Heights with single altered pixels: one that stands more than `limit` m off the median of its
// eight neighbours takes that median. Real ground does not jump that far and back in one pixel.
export function despike(h, size, limit = 100) {
  const src = Float32Array.from(h), near = new Float32Array(8);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= 0 && yy >= 0 && xx < size && yy < size) near[n++] = src[yy * size + xx];
    }
    const s = near.subarray(0, n).sort(), med = (s[(n - 1) >> 1] + s[n >> 1]) / 2;
    if (Math.abs(src[y * size + x] - med) > limit) h[y * size + x] = med;
  }
  return h;
}
