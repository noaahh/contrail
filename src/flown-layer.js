// Draws the recorded ways of planes (flown.js) on the map, coloured by height, and finds the one under the
// mouse. Thousands of lines take too long to draw in every frame, so they are a picture that moves with the
// map and is drawn anew by a worker (flown-worker.js) once the map holds still.
import { worldX, worldY } from '../core/mercator.js';
import { bandOf, trackLines } from '../core/tracks.js';
import { flownTracks } from './flown.js';
import { AMBER, drawLabel, labelSize } from './sky-draw.js';
import { store } from './store.js';

// By band of core/tracks.js BANDS, low to high: the low ones stand out most from the map under them.
export const FLOWN_COLORS = { dark: ['#f7e6ff', '#cf9ff5', '#9c6bd3', '#6a51ad'], light: ['#35105e', '#7436a3', '#a36fc9', '#c3a2de'] };
const MARGIN = 160, STILL_MS = 120, STALE_MS = 1200, NEAR = 9;

// redraw(): asks the map for another frame.
export function createFlownLayer({ redraw }) {
  let worker = null, sent = null, asked = null; // asked: what the worker is drawing
  let made = null, camera = '', movedAt = 0, timer = 0, hovered = null, pinned = null, list = [], listKey = null;

  // Where map units go on the screen: x * k + x0, y * k + y0.
  const placeOf = (v) => ({ k: 2 ** v.zoom, x0: v.width / 2 - worldX(v.lon, v.zoom), y0: v.height / 2 + v.shift - worldY(v.lat, v.zoom) });
  function current() {
    const { flown, flownInfo } = store.get(), key = `${flownInfo?.version} ${flown?.src}`;
    if (key !== listKey) {
      listKey = key;
      list = flown ? flownTracks() : [];
      const again = (t) => t && list.find((x) => x.id === t.id);
      hovered = again(hovered) ?? null; pinned = again(pinned) ?? null;
    }
    return list;
  }

  // One line through the points i..j of a track, broken where nothing is known.
  function trace(to, t, p, i, j, dx = 0, dy = 0) {
    for (let n = i; n <= j; n++) {
      const x = t.x[n] * p.k + p.x0 + dx, y = t.y[n] * p.k + p.y0 + dy;
      if (n === i || t.points[n].gap) to.moveTo(x, y); else to.lineTo(x, y);
    }
  }

  // All tracks behind each other, for the worker.
  function flat() {
    const n = list.reduce((s, t) => s + t.points.length, 0), box = new Float64Array(list.length * 4), start = new Uint32Array(list.length + 1);
    const out = { x: new Float64Array(n), y: new Float64Array(n), band: new Uint8Array(n), gap: new Uint8Array(n), start, box };
    let i = 0;
    list.forEach((t, k) => {
      start[k] = i; box.set(t.box, k * 4);
      out.x.set(t.x, i); out.y.set(t.y, i);
      for (const p of t.points) { out.band[i] = bandOf(p.alt); out.gap[i++] = +p.gap; }
    });
    start[list.length] = i;
    return out;
  }

  function paint(v, p, dark, dpr, content, key) {
    if (asked) return; // it asks for a frame when it is done, and that one sees what changed since
    if (!worker) {
      worker = new Worker(new URL('./flown-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { made?.picture.close(); made = { ...data, took: performance.now() - data.at }; asked = null; redraw(); };
      worker.onerror = (e) => console.warn('flown', e.message);
    }
    if (sent !== listKey) { const ways = flat(); sent = listKey; worker.postMessage({ ways }, Object.values(ways).map((a) => a.buffer)); }
    asked = { k: p.k, x0: p.x0 + MARGIN, y0: p.y0 + MARGIN, w: v.width + 2 * MARGIN, h: v.height + 2 * MARGIN, dpr, colors: FLOWN_COLORS[dark ? 'dark' : 'light'], content, camera: key, at: performance.now() };
    worker.postMessage({ paint: asked });
  }

  // The point of a track nearest to x, y on the screen: { d (px), at: { t, alt, x, y } }.
  function nearest(t, p, x, y) {
    let best = null;
    for (let i = 1; i < t.points.length; i++) {
      if (t.points[i].gap) continue;
      const ax = t.x[i - 1] * p.k + p.x0, ay = t.y[i - 1] * p.k + p.y0, bx = t.x[i] * p.k + p.x0 - ax, by = t.y[i] * p.k + p.y0 - ay;
      const len = bx * bx + by * by, s = len ? Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / len)) : 0;
      const qx = ax + bx * s, qy = ay + by * s, d = Math.hypot(x - qx, y - qy);
      if (d > NEAR || (best && d >= best.d)) continue;
      const a = t.points[i - 1], b = t.points[i];
      best = { d, at: { t: a.t + (b.t - a.t) * s, alt: a.alt == null || b.alt == null ? null : a.alt + (b.alt - a.alt) * s, x: qx, y: qy } };
    }
    return best;
  }
  function under(v, x, y) {
    const p = placeOf(v);
    let best = null;
    for (const t of current()) {
      if (x < t.box[0] * p.k + p.x0 - NEAR || x > t.box[2] * p.k + p.x0 + NEAR || y < t.box[1] * p.k + p.y0 - NEAR || y > t.box[3] * p.k + p.y0 + NEAR) continue;
      const n = nearest(t, p, x, y);
      if (n && (!best || n.d < best.d)) best = { ...n, track: t };
    }
    return best;
  }

  let mouse = null;
  return {
    draw(to, v, { dark, dpr }) {
      current();
      const p = placeOf(v), now = performance.now(), key = `${v.zoom} ${v.lat} ${v.lon} ${v.width} ${v.height} ${v.shift}`, content = `${listKey} ${dark} ${dpr}`;
      if (key !== camera) { camera = key; movedAt = now; }
      if (!list.length) { made?.picture.close(); made = null; } else if (made?.content !== content || (made.camera !== key && (now - movedAt >= STILL_MS || now - made.at > Math.max(STALE_MS, 5 * made.took)))) paint(v, p, dark, dpr, content, key);
      else if (made.camera !== key) { clearTimeout(timer); timer = setTimeout(redraw, STILL_MS + 10); }
      if (made) {
        const s = p.k / made.k;
        to.drawImage(made.picture, p.x0 - made.x0 * s, p.y0 - made.y0 * s, made.w * s, made.h * s);
      }

      for (const t of new Set([pinned, hovered].filter(Boolean))) {
        const line = new Path2D();
        trace(line, t, p, 0, t.points.length - 1);
        to.save();
        to.lineJoin = 'round'; to.lineCap = 'round';
        to.lineWidth = 6; to.strokeStyle = dark ? 'rgba(5,8,16,0.75)' : 'rgba(255,255,255,0.9)'; to.stroke(line);
        to.lineWidth = 3; to.strokeStyle = dark ? AMBER : '#c77a12'; to.stroke(line);
        to.restore();
      }
    },
    // On top of everything: who it was, and when it was where the mouse is.
    label(to, v) {
      const t = hovered ?? pinned, p = placeOf(v);
      if (!t) return;
      const at = hovered && mouse ? nearest(t, p, mouse.x, mouse.y)?.at : null, end = t.points.length - 1;
      const x = at?.x ?? t.x[end] * p.k + p.x0, y = at?.y ?? t.y[end] * p.k + p.y0, lines = trackLines(t, at, Date.now()), { w, h } = labelSize(to, lines, true);
      if (at) { to.save(); to.fillStyle = AMBER; to.strokeStyle = '#0b0f18'; to.lineWidth = 2; to.beginPath(); to.arc(x, y, 5, 0, 2 * Math.PI); to.fill(); to.stroke(); to.restore(); }
      drawLabel(to, Math.max(w / 2 + 6, Math.min(v.width - w / 2 - 6, x)), y + 14 + h > v.height - 60 ? y - h - 12 : y + 14, lines, { strong: true, accent: true });
    },
    // The mouse is at x, y (null: gone). Whether a way is there.
    point(v, at) {
      const n = at && under(v, at.x, at.y), was = hovered;
      hovered = n?.track ?? null; mouse = at;
      if (hovered || was) redraw();
      return !!hovered;
    },
    // Keeps the way at x, y marked, until another place is clicked.
    pin(v, x, y) { pinned = under(v, x, y)?.track ?? null; redraw(); },
    // What all of them cover: [x0, y0, x1, y1] in map units, null when there are none.
    box: () => current().reduce((b, t) => (b ? [Math.min(b[0], t.box[0]), Math.min(b[1], t.box[1]), Math.max(b[2], t.box[2]), Math.max(b[3], t.box[3])] : t.box), null),
    forget() { if (listKey == null) return; clearTimeout(timer); worker?.terminate(); made?.picture.close(); worker = sent = asked = made = hovered = pinned = mouse = null; list = []; listKey = null; },
  };
}
