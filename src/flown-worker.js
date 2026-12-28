// Draws the picture of all recorded ways for flown-layer.js, away from the page: thousands of lines take a
// while, and the map has to keep moving meanwhile.
import { BANDS } from '../core/tracks.js';

let ways = null, canvas = null;

// ways: { x, y (map units at zoom 0), band, gap (1: not joined to the point before), start (first point of each
// track, and the end of the last), box (x0, y0, x1, y1 of each) }, every track behind the other.
// paint: { k, x0, y0, w, h, dpr, colors }: a map unit goes to x * k + x0.
onmessage = ({ data }) => {
  if (data.ways) { ways = data.ways; return; }
  const { k, x0, y0, w, h, dpr, colors } = data.paint, { x, y, band, gap, start, box } = ways, n = start.length - 1;
  canvas ??= new OffscreenCanvas(1, 1);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d', { willReadFrequently: true }), near = []; // that keeps it off the GPU, which the map needs
  for (let t = 0; t < n; t++) if (box[t * 4] * k + x0 < w && box[t * 4 + 2] * k + x0 > 0 && box[t * 4 + 1] * k + y0 < h && box[t * 4 + 3] * k + y0 > 0) near.push(t);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = n === 1 ? 3 : 1.4;
  ctx.globalAlpha = Math.min(0.9, 5 / Math.max(1, near.length) ** 0.3); // many on top of each other still show where most fly
  // The high ones first, so that the low ones are not buried under them.
  for (let b = BANDS.length - 1; b >= 0; b--) {
    ctx.strokeStyle = colors[b];
    for (const t of near) {
      let drawing = false;
      for (let i = start[t] + 1; i < start[t + 1]; i++) {
        if (gap[i] || band[i] !== b) { if (drawing) ctx.stroke(); drawing = false; continue; }
        if (!drawing) { ctx.beginPath(); ctx.moveTo(x[i - 1] * k + x0, y[i - 1] * k + y0); drawing = true; }
        ctx.lineTo(x[i] * k + x0, y[i] * k + y0);
      }
      if (drawing) ctx.stroke();
    }
  }
  const picture = canvas.transferToImageBitmap();
  postMessage({ ...data.paint, picture }, [picture]);
};
