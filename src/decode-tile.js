// Elevation tiles (core/elevation.js) to heights in the browser, off the main thread where it can.
import { decodeTerrarium } from '../core/terrarium.js';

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
