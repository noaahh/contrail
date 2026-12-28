// What is drawn over the sky on the 2D canvas: the hills, blocked sectors, the moon, the compass
// along the horizon, and the planes with their contrails, lights, labels and the selected plane's
// way ahead. Everything is placed with the camera from projection.js, so it sits at its true
// bearing and elevation. Plain functions of (ctx, cam, ...); the scene decides when to call them.
import { dirOf, project, unproject, azOf, pxPerDeg } from '../core/projection.js';
import { bandAt, NONE } from '../core/horizon.js';
import { css, mix, skyColor } from '../core/sky-color.js';
import { nearField } from '../core/near-field.js';
import { AMBER } from '../core/theme.js';

const RAD = Math.PI / 180;
export { AMBER };
export const INK = '#f3f5f9', CARD = 'rgba(10, 14, 24, 0.8)';
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const tmp = {};

// The azimuth range worth drawing for the horizon: the view's width at the horizon, plus margin.
function azRange(cam) {
  const y = Math.min(Math.max(project(cam, ...dirOf(cam.heading, 0), tmp).y, 0), cam.height);
  const l = unproject(cam, -20, y), r = unproject(cam, cam.width + 20, y);
  let a = azOf(l[0], l[1]), b = azOf(r[0], r[1]);
  if (b <= a) b += 360;
  const span = Math.min(b - a, cam.k > 0.5 ? 300 : 178);
  const mid = cam.heading;
  return [mid - span / 2 - 2, mid + span / 2 + 2];
}

// Hills by distance band, far and pale first, near and dark last: atmospheric perspective. Each
// ridge is filled with a gradient across the screen that takes the sky colour at the horizon in
// that direction, so hills towards a sunset are warmer than those on the other side.
const LAYER_MIX = [0, 0.3, 0.5, 0.65, 0.77];
export function drawHills(ctx, cam, horizon, sky, phase) {
  const [a0, a1] = azRange(cam), step = Math.max(0.25, Math.min(1, (a1 - a0) / 600)), bottom = cam.height + 40;
  // The sky colour at the horizon at a few points across the screen.
  const stops = [], c = [0, 0, 0];
  for (let i = 0; i <= 8; i++) {
    const x = (cam.width * i) / 8, d = unproject(cam, x, Math.min(cam.height, Math.max(0, project(cam, ...dirOf(cam.heading, 0), tmp).y)));
    stops.push(skyColor(sky, azOf(d[0], d[1]), 0.5, [...c]));
  }
  const ground = sky.pal.ground, night = phase === 'night' ? 1 : 0;
  for (let b = horizon.bands.length - 1; b >= 0; b--) {
    const t = LAYER_MIX[b] ?? 0.8;
    let started = false, first = 0, last = 0, any = false;
    ctx.beginPath();
    for (let az = a0; az <= a1 + 1e-9; az += step) {
      // From a summit the near ground falls away steeply: it keeps its real angle, so the ridges
      // beyond show over it. Only where a band has nothing does it fall back: the nearest and the
      // farthest to the level horizon (there is always ground), the ones between out of sight.
      let el = bandAt(horizon, b, az);
      if (el === NONE) el = b === 0 || b === horizon.bands.length - 1 ? -0.3 : -30;
      else { any = true; el = Math.max(el, -60); }
      const p = project(cam, ...dirOf(az, el), tmp);
      if (!p.ok) continue;
      if (!started) { ctx.moveTo(p.x, bottom); ctx.lineTo(p.x, p.y); first = p.x; started = true; } else ctx.lineTo(p.x, p.y);
      last = p.x;
    }
    if (!started || !any) continue;
    ctx.lineTo(last, bottom); ctx.lineTo(first, bottom); ctx.closePath();
    const g = ctx.createLinearGradient(0, 0, cam.width, 0);
    stops.forEach((s, i) => g.addColorStop(i / 8, css(mix(ground, s, t * (1 - 0.25 * night)))));
    ctx.fillStyle = g;
    ctx.fill();
  }
}

// config `blocked` sectors: the near field as a calm silhouette (near-field.js), a tree line with
// soft roofs in front, both darker than the nearest hills. sky: for the colours of the hour.
const fields = new Map();
const fieldOf = (from, to, below) => {
  const key = `${from} ${to} ${below}`;
  if (!fields.has(key)) fields.set(key, nearField(from, to, below));
  return fields.get(key);
};
function fillOutline(ctx, cam, pts, bottom, p) {
  let started = false, first = 0, last = 0;
  ctx.beginPath();
  for (const [az, el] of pts) {
    project(cam, ...dirOf(az, el, tmpDir), p);
    if (!p.ok) continue;
    if (!started) { ctx.moveTo(p.x, bottom); first = p.x; started = true; }
    ctx.lineTo(p.x, p.y);
    last = p.x;
  }
  if (!started) return;
  ctx.lineTo(last, bottom); ctx.lineTo(first, bottom); ctx.closePath();
  ctx.fill();
}
const tmpDir = [0, 0, 0];
// Each layer is darkest at its top and settles towards the ground's colour under the horizon, so
// it stands on the ground instead of hanging down the screen like a curtain.
export function drawBlocked(ctx, cam, blocked, sky) {
  if (!blocked?.length) return;
  const bottom = cam.height + 40, p = {}, ground = sky.pal.ground, black = [0, 0, 0];
  const layer = (top, k, foot) => {
    const g = ctx.createLinearGradient(0, top, 0, foot);
    g.addColorStop(0, css(mix(ground, black, k)));
    g.addColorStop(1, css(mix(ground, black, k * 0.45)));
    return g;
  };
  for (const [from, to, below] of blocked) {
    // The gradient runs down the screen, measured straight ahead (the sector may be off to a side).
    const field = fieldOf(from, to, below);
    const top = project(cam, ...dirOf(cam.heading, below, tmpDir), p).y, foot = project(cam, ...dirOf(cam.heading, -4, tmpDir), p).y;
    if (!Number.isFinite(top) || !Number.isFinite(foot) || foot <= top) continue;
    ctx.fillStyle = layer(top, 0.3, foot);
    fillOutline(ctx, cam, field.trees, bottom, p);
    ctx.fillStyle = layer(top, 0.42, foot);
    for (const roof of field.roofs) fillOutline(ctx, cam, roof, bottom, p);
  }
}

// The moon at its real place, size and phase: the lit part faces the sun. moon: astro.js
// moonPosition with `apparent` (refracted) [az, el]; sun: ENU unit vector; dark: 0 by day .. 1 at night.
export function drawMoon(ctx, cam, moon, sun, dark) {
  const p = project(cam, ...dirOf(...moon.apparent), {});
  if (!p.ok || p.x < -50 || p.x > cam.width + 50 || p.y < -50 || p.y > cam.height + 50) return;
  const r = Math.max(6, moon.radius * pxPerDeg(cam)); // at least 12 px across: the real 0.5° is a speck at a wide view
  // Towards the sun on screen: a point a little along the great circle from the moon to the sun.
  const m = dirOf(...moon.apparent), dot = m[0] * sun[0] + m[1] * sun[1] + m[2] * sun[2];
  const toward = m.map((v, i) => v + 0.02 * (sun[i] - dot * v)), q = project(cam, ...toward, {});
  const angle = Math.atan2(q.y - p.y, q.x - p.x);
  ctx.save();
  ctx.translate(p.x, p.y);
  if (dark > 0.2) { // a soft halo at night
    const g = ctx.createRadialGradient(0, 0, r, 0, 0, r * 6);
    g.addColorStop(0, `rgba(220, 228, 240, ${0.16 * dark * moon.lit})`);
    g.addColorStop(1, 'rgba(220, 228, 240, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 6, -r * 6, r * 12, r * 12);
    ctx.fillStyle = `rgba(150, 160, 180, ${0.1 * dark})`; // earthshine on the dark part
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 2 * Math.PI); ctx.fill();
  }
  ctx.rotate(angle);
  const cosI = Math.cos(moon.phase * RAD);
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
  ctx.ellipse(0, 0, r * Math.abs(cosI), r, 0, Math.PI / 2, -Math.PI / 2, cosI < 0);
  ctx.closePath();
  ctx.fillStyle = dark > 0.5 ? '#f4f1e6' : `rgba(240, 244, 250, ${0.55 + 0.4 * dark})`;
  ctx.fill();
  ctx.restore();
}

// Compass along the horizon. Labels every 45° (and in degrees when zoomed in), ticks every 5°.
// lo/hi: the band of the screen it may use (it stays on screen when the horizon is not);
// avoid: rectangles to keep the labels out of (the radar disc). Returns its y.
export function drawCompass(ctx, cam, { lo, hi, avoid = [] }) {
  const p0 = project(cam, ...dirOf(cam.heading, 0), tmp);
  const shift = Math.min(Math.max(p0.ok ? p0.y : hi, lo), hi) - (p0.ok ? p0.y : hi);
  const hspan = cam.width / pxPerDeg(cam), step = hspan < 25 ? 10 : hspan < 60 ? 15 : 45;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(5, 8, 16, 0.8)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = INK;
  const p = {};
  for (let b = 0; b < 360; b += 5) {
    project(cam, ...dirOf(b, 0), p);
    if (!p.ok || p.x < -20 || p.x > cam.width + 20) continue;
    const y = p.y + shift, major = b % 45 === 0, label = major || b % step === 0;
    if (avoid.some((r) => p.x > r.x - 24 && p.x < r.x + r.w + 24 && y > r.y - 22 && y < r.y + r.h + 6)) continue;
    ctx.globalAlpha = major ? 0.9 : 0.45;
    ctx.fillRect(p.x - 0.5, y - (major ? 7 : 4), 1, major ? 7 : 4);
    if (!label) continue;
    ctx.globalAlpha = major ? 1 : 0.7;
    ctx.font = major ? `${b === 0 ? 600 : 500} ${b === 0 ? 15 : 13}px "Inter Variable", system-ui, sans-serif` : '500 12px "Inter Variable", system-ui, sans-serif';
    ctx.fillText(major ? POINTS[b / 45] : String(b).padStart(3, '0'), p.x, y - 12);
  }
  ctx.restore();
  return shift;
}

// An amber notch on the horizon under the selected plane's bearing.
export function drawBearingMark(ctx, cam, bearing, shift) {
  const p = project(cam, ...dirOf(bearing, 0), {});
  if (!p.ok || p.x < 0 || p.x > cam.width) return;
  const y = p.y + shift;
  ctx.fillStyle = AMBER;
  ctx.beginPath(); ctx.moveTo(p.x, y - 1); ctx.lineTo(p.x - 5, y - 9); ctx.lineTo(p.x + 5, y - 9); ctx.fill();
}

// A quiet marker where an airport lies on the horizon: a short stem and its name, small. taken:
// the [left, right] of names already drawn; a name that would run into one is left out, the stem stays.
export function drawAirportMark(ctx, cam, { az, el, name }, taken = []) {
  const p = project(cam, ...dirOf(az, el), {});
  if (!p.ok || p.x < 0 || p.x > cam.width || p.y < 0 || p.y > cam.height) return;
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = INK;
  ctx.fillRect(p.x - 0.5, p.y - 10, 1, 8);
  ctx.font = '500 11px "Inter Variable", system-ui, sans-serif';
  const half = ctx.measureText(name).width / 2 + 8, l = p.x - half, r = p.x + half;
  if (!taken.some(([a, b]) => l < b && r > a)) {
    taken.push([l, r]);
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(5, 8, 16, 0.8)';
    ctx.shadowBlur = 4;
    ctx.fillText(name, p.x, p.y - 14);
  }
  ctx.restore();
}

// --- planes -------------------------------------------------------------------------------------

export const BODY = new Path2D('M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z');
const glow = (r, g, b, size = 24, core = 0.3) => {
  const c = document.createElement('canvas');
  c.width = c.height = size * 2;
  const x = c.getContext('2d'), gr = x.createRadialGradient(size, size, 0, size, size, size);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(core, `rgba(${r},${g},${b},0.8)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, size * 2, size * 2);
  return c;
};
let LIGHTS;
const lights = () => (LIGHTS ??= { red: glow(255, 90, 79), green: glow(82, 240, 138), white: glow(255, 255, 255), landing: glow(255, 248, 230, 32, 0.2), strobe: glow(255, 255, 255, 32, 0.25) });

// A far plane (beyond labels.js DOT_M): too small for the silhouette, but still a plane, not a
// star. By day and in the golden hour a tiny dark cross along its track, the way a distant
// airliner looks against bright sky, with a short contrail stub behind it when it cruises high.
// At dusk the cross turns pale (high up it is still in sunlight) and its lights come on. At night
// only its lights: red and green wingtips, a white tail and, with the strobe, a red beacon. Stars
// stay plain white points (sky-gl.js), so the colours tell them apart.
// s: { x, y, rot (rad, nose up = 0), k (size, 1 at the default zoom), tone: 'dark' | 'pale' | null,
// lights, beacon, stub (px, 0: none), stubImage (contrailStub), hidden, alpha }
const FAR_BODY = [[-0.7, -4, 1.4, 7.5], [-3.7, -1.1, 7.4, 1.4], [-1.7, 2.6, 3.4, 1.1]]; // fuselage, wings, tail: x, y, w, h
export function drawFar(ctx, s) {
  ctx.save();
  ctx.globalAlpha = s.alpha ?? 1;
  ctx.translate(s.x, s.y);
  ctx.rotate(s.rot);
  ctx.scale(s.k, s.k);
  if (s.stub > 0 && s.stubImage) ctx.drawImage(s.stubImage, -0.9, 3, 1.8, s.stub / s.k);
  if (s.tone) {
    ctx.fillStyle = s.tone === 'dark' ? 'rgba(34, 44, 62, 0.82)' : 'rgba(232, 232, 246, 0.85)';
    for (const [x, y, w, h] of FAR_BODY) ctx.fillRect(x, y, w, h);
  }
  if (s.lights && !s.hidden) {
    const l = lights(), a = ctx.globalAlpha;
    ctx.globalAlpha = a * 0.9;
    ctx.drawImage(l.red, -6, -3.5, 5, 5);
    ctx.drawImage(l.green, 1, -3.5, 5, 5);
    ctx.globalAlpha = a * 0.7;
    ctx.drawImage(l.white, -2, 2, 4, 4);
    if (s.beacon) { ctx.globalAlpha = a; ctx.drawImage(l.red, -5, -5, 10, 10); }
  }
  ctx.restore();
}
// The stub's image: a short soft line, strong at the plane and fading away from it. color: 'r, g, b'.
const stubs = new Map();
export function contrailStub(color, alpha) {
  const key = `${color}|${alpha}`;
  let c = stubs.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = 4; c.height = 64;
    const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, `rgba(${color}, ${alpha})`); g.addColorStop(0.4, `rgba(${color}, ${alpha * 0.5})`); g.addColorStop(1, `rgba(${color}, 0)`);
    x.fillStyle = g; x.fillRect(0, 0, 4, 64);
    if (stubs.size > 16) stubs.clear();
    stubs.set(key, c);
  }
  return c;
}

// One plane. s: { x, y, size (px across the wings), rot (rad, nose up = 0), color, night, landing,
// strobe, hidden, alpha }
export function drawPlane(ctx, s) {
  ctx.save();
  ctx.globalAlpha = s.alpha ?? 1;
  ctx.translate(s.x, s.y);
  ctx.rotate(s.rot);
  const k = s.size / 20;
  if (s.night) {
    ctx.save(); ctx.scale(k, k); ctx.translate(-11.5, -12);
    ctx.fillStyle = s.color === INK ? 'rgba(200,210,230,0.14)' : s.color;
    ctx.globalAlpha *= s.color === INK ? 1 : 0.55;
    ctx.fill(BODY);
    ctx.restore();
    if (!s.hidden) {
      const l = lights(), g = Math.max(7, s.size * 0.42);
      ctx.drawImage(l.red, -s.size * 0.42 - g / 2, s.size * 0.12 - g / 2, g, g);
      ctx.drawImage(l.green, s.size * 0.42 - g / 2, s.size * 0.12 - g / 2, g, g);
      ctx.drawImage(l.white, -g * 0.35, s.size * 0.45 - g * 0.35, g * 0.7, g * 0.7);
      // Lights stay small as the plane grows: a near plane is a shape with lights on it, not a glare.
      if (s.landing) { const L = Math.min(18, Math.max(9, s.size * 0.45)); ctx.drawImage(l.landing, -L / 2, -s.size * 0.45 - L / 2, L, L); }
      if (s.strobe) { const S = Math.min(22, Math.max(11, s.size * 0.6)); ctx.drawImage(l.strobe, -S / 2, -S / 2, S, S); }
    }
  } else {
    ctx.scale(k, k); ctx.translate(-11.5, -12);
    if (s.hidden) {
      ctx.lineWidth = 1.4 / k;
      ctx.strokeStyle = s.color;
      ctx.stroke(BODY);
    } else {
      ctx.fillStyle = s.color;
      ctx.fill(BODY);
      ctx.lineWidth = 0.9 / k * 1.2;
      ctx.strokeStyle = 'rgba(10, 14, 24, 0.55)';
      ctx.stroke(BODY);
    }
  }
  ctx.restore();
}

// A contrail: a soft line through the plane's past positions (screen points, newest first),
// fading out behind it. width and alpha by the caller (high cruising traffic leaves more).
export function drawContrail(ctx, pts, { width, alpha, color }) {
  if (pts.length < 2) return;
  const a = pts[0], z = pts.at(-1);
  if (Math.hypot(z.x - a.x, z.y - a.y) < 3) return;
  const g = ctx.createLinearGradient(a.x, a.y, z.x, z.y);
  g.addColorStop(0, `rgba(${color}, ${alpha})`);
  g.addColorStop(0.35, `rgba(${color}, ${alpha * 0.55})`);
  g.addColorStop(1, `rgba(${color}, 0)`);
  ctx.strokeStyle = g;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.lineWidth = width * 2.6;
  ctx.globalAlpha = 0.28;
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.globalAlpha = 1;
  ctx.stroke();
}

// Label by a plane: a dark pill with the name (and a second, quieter line). x is its centre, y its
// top. Returns its box for tapping. labelSize: the box it will need, to find it a free place.
const widths = new Map();
const measure = (ctx, font, text) => {
  const key = `${font}|${text}`;
  let w = widths.get(key);
  if (w == null) { ctx.font = font; w = ctx.measureText(text).width; if (widths.size > 2000) widths.clear(); widths.set(key, w); }
  return w;
};
export const STRONG_FONT = '600 14px "Inter Variable", system-ui, sans-serif', SMALL_FONT = '500 12px "Inter Variable", system-ui, sans-serif';
export function labelSize(ctx, lines, strong) {
  const font = strong ? STRONG_FONT : SMALL_FONT;
  return {
    w: Math.max(measure(ctx, font, lines[0]), lines[1] ? measure(ctx, SMALL_FONT, lines[1]) : 0) + (strong ? 16 : 12),
    h: (strong ? 26 : 21) + (lines[1] ? 16 : 0),
  };
}
export function drawLabel(ctx, x, y, lines, { strong, alpha = 1, accent = false }) {
  const font = strong ? STRONG_FONT : SMALL_FONT, sub = SMALL_FONT, { w, h } = labelSize(ctx, lines, strong);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = CARD;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 7); ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = font; ctx.fillStyle = accent ? AMBER : INK;
  ctx.fillText(lines[0], x, y + (strong ? 6 : 4));
  if (lines[1]) { ctx.font = sub; ctx.fillStyle = '#c3ccda'; ctx.fillText(lines[1], x, y + (strong ? 23 : 20)); }
  ctx.restore();
  return { x: x - w / 2, y, w, h };
}

// The selection ring, growing in as it appears.
export function drawRing(ctx, x, y, r, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.stroke();
  ctx.restore();
}

// The selected plane's way to its closest approach: amber dashes and a ring (the scene places the
// words for when next to it, with the other labels).
export function drawAhead(ctx, pts) {
  if (pts.length < 2) return;
  ctx.save();
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([9, 8]);
  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const end = pts.at(-1);
  ctx.fillStyle = 'rgba(10, 14, 24, 0.35)';
  ctx.beginPath(); ctx.arc(end.x, end.y, 9, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  ctx.restore();
}

