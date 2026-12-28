// Draws squares of the ground (core/heat.js) on the map as a heatmap: one pixel for each square in a small
// picture, which the canvas stretches smoothly over the map. So it costs the same however many there are.
import { liftFor, squareAt, squareOf } from '../core/heat.js';
import { fromScreen, TILE, worldX, worldY } from '../core/mercator.js';

// From little to much. A share goes from the blue of the other sources (only they had the planes) to the amber
// of your antenna (you heard them too), as on the Station's pages.
export const SHARE_COLORS = { dark: ['#4f8fe6', '#8f97a6', '#f0b04a'], light: ['#2f6fd0', '#b9b3a6', '#e08a00'] };
export const HEARD_COLORS = { dark: ['#5a3a14', '#97621b', '#d99a2f', '#ffe0a3'], light: ['#f4cf85', '#eba73a', '#d0800f', '#a35600'] };
const STEPS = 64;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// alpha: [at the little end, at the much end].
function ramp(colors, alpha) {
  const stops = colors.map(rgb), out = new Uint8ClampedArray(STEPS * 4);
  for (let i = 0; i < STEPS; i++) {
    const v = i / (STEPS - 1), at = v * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(at));
    for (let c = 0; c < 3; c++) out[i * 4 + c] = stops[k][c] + (stops[k + 1][c] - stops[k][c]) * (at - k);
    out[i * 4 + 3] = 255 * (alpha[0] + (alpha[1] - alpha[0]) * v);
  }
  return out;
}

export function createHeatLayer() {
  let made = null;
  // values: core/heat.js flownHeat or heardHeat. A pixel around it stays empty, so that the edge fades.
  function paint(values, level, colors, alpha) {
    if (!values.size) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const at = [...values].map(([key, v]) => { const s = squareOf(key, level); x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); return [s.x, s.y, v]; });
    x0--; y0--;
    const picture = document.createElement('canvas'), w = picture.width = x1 - x0 + 2, h = picture.height = y1 - y0 + 2;
    const image = new ImageData(w, h), color = ramp(colors, alpha);
    for (const [x, y, v] of at) { const i = Math.round(v * (STEPS - 1)) * 4; image.data.set(color.subarray(i, i + 4), ((y - y0) * w + x - x0) * 4); }
    picture.getContext('2d').putImageData(image, 0, 0);
    return { picture, x0, y0, w, h };
  }
  return {
    // key: changes when what is drawn does. valuesOf(by): the values `by` levels up.
    draw(ctx, v, { key, level, valuesOf, colors, alpha }) {
      const by = liftFor(level, v.zoom), full = `${key} ${by}`;
      if (made?.key !== full) made = { key: full, ...paint(valuesOf(by), level - by, colors, alpha) };
      if (!made.picture) return;
      const px = TILE * 2 ** (v.zoom - level + by);
      ctx.save();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(made.picture, made.x0 * px + v.width / 2 - worldX(v.lon, v.zoom), made.y0 * px + v.height / 2 + v.shift - worldY(v.lat, v.zoom), made.w * px, made.h * px);
      ctx.restore();
    },
    // The counts of the square at a place on the screen.
    under(v, cells, level, { x, y }) { const p = fromScreen(v, x, y - v.shift); return cells.get(squareAt(p.lat, p.lon, level)); },
    forget() { made = null; },
  };
}
