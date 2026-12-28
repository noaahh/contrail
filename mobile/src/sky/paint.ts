import { BlendMode, FilterMode, MipmapMode, PaintStyle, PointMode, Skia, StrokeCap, StrokeJoin, TileMode, type SkCanvas, type SkImage, type SkPath, type SkRuntimeEffect, type SkShader } from '@shopify/react-native-skia';
import { project } from '@core/projection.js';
import { SUN_R } from '@core/sun.js';
import { AMBER_RGB } from '@core/theme.js';
import { AHEAD_MAX_S, AHEAD_S, type Scene, type ScenePlane } from '../engine/engine';
import { ALPHAS, SIZES, TINTS, type Heavens } from '../engine/heavens';
import type { Camera } from './camera';

// Everything on the sky's canvas, drawn on the UI thread from what the engine last said. One
// function per layer, back to front.
export type Kit = { sky: SkRuntimeEffect; hills: SkRuntimeEffect; plane: SkPath };
export type Backdrop = { now: Heavens; sky: SkImage };
export type Ridge = { image: SkImage; dim: boolean };

// Material's airplane, nose up, about its centre: the web app's silhouette.
export const planePath = () => Skia.Path.MakeFromSVGString('M9.5 4v-2l-8-5V-8.5c0-.83-.67-1.5-1.5-1.5S-1.5-9.33-1.5-8.5V-3l-8 5v2l8-2.5V7l-2 1.5V10l3.5-1 3.5 1v-1.5L1.5 7v-5.5l8 2.5z')!;

const rgba = (c: number[], a: number) => { 'worklet'; return Float32Array.of(c[0], c[1], c[2], a); };
const clamp01 = (v: number) => { 'worklet'; return Math.min(1, Math.max(0, v)); };
const AMBER = AMBER_RGB, CREAM = [1, 0.965, 0.875], NAVY = [0.082, 0.161, 0.259], INK = [0.04, 0.055, 0.094];

// Where a plane of the scene is at server time t, straight on from where it was.
export function whereAt(s: Scene, p: ScenePlane, t: number): { d: number[]; hidden: number } {
  'worklet';
  const k = Math.max(0, Math.min(t, s.until) - s.t) / 1000;
  return { d: [p.p[0] + p.v[0] * k, p.p[1] + p.v[1] * k, p.p[2] + p.v[2] * k], hidden: clamp01(p.from + (p.to - p.from) * Math.min(1, k)) };
}
const planeSize = (dist: number) => { 'worklet'; return 22 - 6 * clamp01((dist - 8000) / 37000); };

// The plane under a tap: the nearest within a thumb's reach, a tie to the closer aircraft.
export function planeAt(cam: Camera, s: Scene | null, t: number, x: number, y: number, reach = 30): string | null {
  'worklet';
  let best: string | null = null, d0 = reach, dist = Infinity;
  for (const p of s?.planes ?? []) {
    const w = whereAt(s!, p, t);
    if (w.hidden > 0.5) continue;
    const q = project(cam, w.d[0], w.d[1], w.d[2], {}) as { x: number; y: number; ok: boolean };
    const d = Math.hypot(q.x - x, q.y - y);
    if (!q.ok || d > reach || !(best == null || d < d0 - 2 || (d <= d0 + 2 && p.dist < dist))) continue;
    best = p.id; d0 = d; dist = p.dist;
  }
  return best;
}

// Where Find aims: two arcs about the middle, and an arrow while the plane is further out than that.
export type Mark = { arrow: number | null; locked: number; alpha: number; ring: boolean }; // arrow: radians clockwise from up
export function paintMark(c: SkCanvas, cam: Camera, m: Mark) {
  'worklet';
  const line = Skia.Paint(), box = Skia.XYWHRect(cam.cx - 34, cam.cy - 34, 68, 68), a = m.alpha;
  line.setAntiAlias(true); line.setStyle(PaintStyle.Stroke); line.setStrokeCap(StrokeCap.Round);
  for (const [w, col] of [[3.5, rgba(INK, 0.55 * a)], [1.5, rgba([1, 1 + (AMBER[1] - 1) * m.locked, 1 + (AMBER[2] - 1) * m.locked], a)]] as [number, Float32Array][]) {
    line.setStrokeWidth(w); line.setColor(col);
    c.drawArc(box, -62, 124, false, line); c.drawArc(box, 118, 124, false, line);
  }
  const dot = Skia.Paint();
  dot.setAntiAlias(true);
  dot.setColor(rgba(INK, 0.55 * a)); c.drawCircle(cam.cx, cam.cy, 3, dot);
  dot.setColor(rgba([1, 1, 1], a)); c.drawCircle(cam.cx, cam.cy, 2, dot);
  if (m.arrow == null) return;
  c.save(); c.translate(cam.cx, cam.cy); c.rotate((m.arrow * 180) / Math.PI, 0, 0); c.translate(0, -76);
  line.setStrokeJoin(StrokeJoin.Round);
  for (const [w, col] of [[7, rgba(INK, 0.45)], [4, rgba(AMBER, 1)]] as [number, Float32Array][]) {
    line.setStrokeWidth(w); line.setColor(col);
    c.drawLine(0, 13, 0, -13, line); c.drawLine(0, -13, -11, -2, line); c.drawLine(0, -13, 11, -2, line);
  }
  c.restore();
}

// Dark behind the status bar, whose clock stays white over a bright sky.
export function paintShade(c: SkCanvas, cam: Camera) {
  'worklet';
  const paint = Skia.Paint();
  paint.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: 0 }, { x: 0, y: 110 }, [rgba(INK, 0.5), rgba(INK, 0)], null, TileMode.Clamp));
  c.drawRect(Skia.XYWHRect(0, 0, cam.width, 110), paint);
}

function head(cam: Camera): number[] {
  'worklet';
  return [cam.cx, cam.cy, cam.scale, cam.k, cam.f[0], cam.f[1], cam.f[2], cam.r[0], cam.r[1], cam.r[2], cam.u[0], cam.u[1], cam.u[2]];
}
const skyTex = (b: Backdrop): SkShader => { 'worklet'; return b.sky.makeShaderOptions(TileMode.Repeat, TileMode.Clamp, FilterMode.Linear, MipmapMode.None); };

export function paintSky(c: SkCanvas, kit: Kit, cam: Camera, b: Backdrop) {
  'worklet';
  const h = b.now, moonR = Math.max(h.moonRadius, 6 / cam.scale), paint = Skia.Paint();
  // By position, in the order the shader declares them (shader.test.ts).
  paint.setShader(kit.sky.makeShaderWithChildren([...head(cam), ...h.sun, ...h.sunColor, SUN_R, h.sunOn, ...h.moon, moonR, h.lit, h.dark], [skyTex(b)]));
  c.drawRect(Skia.XYWHRect(0, 0, cam.width, cam.height), paint);
}

export function paintStars(c: SkCanvas, cam: Camera, b: Backdrop) {
  'worklet';
  if (!b.now.cells.length) return;
  // The widest angle on screen, plus half a cell.
  const far = Math.atan(Math.hypot(cam.width, cam.height * 1.2) / 2 / cam.scale) * 1.25 + 0.2, least = Math.cos(Math.min(Math.PI, far));
  const buckets: { x: number; y: number }[][] = [], q = {} as { x: number; y: number; ok: boolean };
  for (const cell of b.now.cells) {
    if (cell.dir[0] * cam.f[0] + cell.dir[1] * cam.f[1] + cell.dir[2] * cam.f[2] < least) continue;
    const s = cell.stars;
    for (let i = 0; i < s.length; i += 4) {
      project(cam, s[i], s[i + 1], s[i + 2], q);
      if (!q.ok || q.x < -4 || q.y < -4 || q.x > cam.width + 4 || q.y > cam.height) continue;
      (buckets[s[i + 3]] ??= []).push({ x: q.x, y: q.y });
    }
  }
  const paint = Skia.Paint();
  paint.setStyle(PaintStyle.Stroke); paint.setStrokeCap(StrokeCap.Round); paint.setAntiAlias(true); paint.setBlendMode(BlendMode.Plus);
  buckets.forEach((pts, i) => {
    'worklet';
    const a = i % ALPHAS.length, k = Math.floor(i / ALPHAS.length);
    paint.setColor(rgba(TINTS[k % TINTS.length], ALPHAS[a]));
    paint.setStrokeWidth(SIZES[Math.floor(k / TINTS.length)]);
    c.drawPoints(PointMode.Points, pts, paint);
  });
}

export function paintHills(c: SkCanvas, kit: Kit, cam: Camera, b: Backdrop, now: Ridge, next: Ridge, blend: number) {
  'worklet';
  const child = (r: Ridge) => { 'worklet'; return r.image.makeShaderOptions(TileMode.Clamp, TileMode.Clamp, FilterMode.Nearest, MipmapMode.None); };
  const paint = Skia.Paint(), dim = (now.dim ? 1 - blend : 0) + (next.dim ? blend : 0);
  paint.setShader(kit.hills.makeShaderWithChildren([...head(cam), blend, b.now.phase === 'night' ? 1 : 0, dim, now.image.width(), ...b.now.ground], [skyTex(b), child(now), child(next)]));
  c.drawRect(Skia.XYWHRect(0, 0, cam.width, cam.height), paint);
}

// Contrails: soft lines through where the planes have been, fading out behind them. The chosen
// plane's is solid, with its way ahead dashed and fading over five minutes.
export function paintTrails(c: SkCanvas, cam: Camera, s: Scene, h: Heavens, t: number, chosen: string | null) {
  'worklet';
  const paint = Skia.Paint(), a = {} as any, z = {} as any;
  paint.setStyle(PaintStyle.Stroke); paint.setStrokeCap(StrokeCap.Round); paint.setAntiAlias(true);
  const bright = h.phase === 'night' ? 0.3 : h.phase === 'dusk' ? 0.6 : 1;
  for (const p of s.planes) {
    const mine = p.id === chosen, w = whereAt(s, p, t), n = p.trail.length / 3;
    if (n < 2) continue;
    // By length along the trail, so a straight flight with two points fades like any other.
    let total = 0;
    for (let i = 1; i < n; i++) total += Math.hypot(p.trail[i * 3] - p.trail[i * 3 - 3], p.trail[i * 3 + 1] - p.trail[i * 3 - 2], p.trail[i * 3 + 2] - p.trail[i * 3 - 1]);
    if (!total) continue;
    let done = 0, x = w.d[0], y = w.d[1], u = w.d[2];
    project(cam, x, y, u, a);
    const k = (mine ? Math.min(0.9, p.high * 1.6) : p.high) * bright * (s.dim ? 0.4 : 1);
    for (let i = 1; i < n; i++) {
      const X = p.trail[i * 3], Y = p.trail[i * 3 + 1], U = p.trail[i * 3 + 2];
      const len = Math.hypot(X - p.trail[i * 3 - 3], Y - p.trail[i * 3 - 2], U - p.trail[i * 3 - 1]), parts = Math.max(1, Math.ceil((len / total) * 8));
      const x0 = x, y0 = y, u0 = u;
      for (let j = 1; j <= parts; j++) {
        const f = j / parts, fade = 1 - (done + len * f) / total;
        x = x0 + (X - x0) * f; y = y0 + (Y - y0) * f; u = u0 + (U - u0) * f;
        project(cam, x, y, u, z);
        if (a.ok && z.ok && Math.max(a.x, z.x) > -50 && Math.min(a.x, z.x) < cam.width + 50) {
          const col = mine ? AMBER : h.trail;
          paint.setStrokeWidth(p.high > 0.5 ? 4.4 : 3); paint.setColor(rgba(col, k * fade * 0.28)); c.drawLine(a.x, a.y, z.x, z.y, paint);
          paint.setStrokeWidth(p.high > 0.5 ? 1.8 : 1.2); paint.setColor(rgba(col, k * (0.25 + 0.75 * fade) * fade)); c.drawLine(a.x, a.y, z.x, z.y, paint);
        }
        a.x = z.x; a.y = z.y; a.ok = z.ok;
      }
      done += len;
    }
  }
  if (!s.ahead || !chosen || s.dim) return;
  paint.setStrokeCap(StrokeCap.Butt); paint.setStrokeWidth(1.5);
  const g = s.ahead.pts;
  let run = 0;
  project(cam, g[0], g[1], g[2], a);
  for (let i = 1; i < g.length / 3; i++) {
    project(cam, g[i * 3], g[i * 3 + 1], g[i * 3 + 2], z);
    const len = Math.hypot(z.x - a.x, z.y - a.y), at = s.ahead.t + i * AHEAD_S * 1000;
    if (a.ok && z.ok && len < 400 && at > t) {
      paint.setColor(rgba(AMBER, 0.9 * (1 - (i * AHEAD_S) / AHEAD_MAX_S)));
      // Dashes of 5 with gaps of 6, carried on from one stretch to the next.
      for (let d = -(run % 11); d < len; d += 11) {
        const from = Math.max(0, d), to = Math.min(len, d + 5);
        if (to > from) c.drawLine(a.x + ((z.x - a.x) * from) / len, a.y + ((z.y - a.y) * from) / len, a.x + ((z.x - a.x) * to) / len, a.y + ((z.y - a.y) * to) / len, paint);
      }
    }
    run += len;
    a.x = z.x; a.y = z.y; a.ok = z.ok;
  }
}

export function paintPlanes(c: SkCanvas, kit: Kit, cam: Camera, s: Scene, h: Heavens, t: number, o: { chosen: string | null; only: boolean; ring: boolean }) {
  'worklet';
  const fill = Skia.Paint(), line = Skia.Paint(), q = {} as any, n = {} as any;
  fill.setAntiAlias(true); line.setAntiAlias(true); line.setStyle(PaintStyle.Stroke); line.setStrokeJoin(StrokeJoin.Round);
  const night = h.phase === 'night', dusk = h.phase === 'dusk', body = h.phase === 'day' ? NAVY : CREAM;
  for (const p of [...s.planes].sort((x, y) => { 'worklet'; return y.dist - x.dist; })) {
    const mine = p.id === o.chosen;
    if (o.only && !mine) continue;
    const w = whereAt(s, p, t), alpha = (1 - w.hidden) * (s.dim ? 0.4 : 1) * (p.inView ? 1 : 0.5) * (p.dist > 90000 ? 0.6 : 1);
    if (alpha < 0.02) continue;
    project(cam, w.d[0], w.d[1], w.d[2], q);
    if (!q.ok || q.x < -30 || q.y < -30 || q.x > cam.width + 30 || q.y > cam.height + 30) continue;
    project(cam, w.d[0] + p.v[0] * 3, w.d[1] + p.v[1] * 3, w.d[2] + p.v[2] * 3, n);
    const size = planeSize(p.dist), k = size / 20, turn = (Math.atan2(n.x - q.x, q.y - n.y) * 180) / Math.PI;
    c.save(); c.translate(q.x, q.y); c.rotate(turn, 0, 0); c.scale(k, k);
    if (!night) {
      line.setColor(rgba(h.phase === 'day' ? [1, 1, 1] : INK, alpha * 0.4)); line.setStrokeWidth(1 / k);
      c.drawPath(kit.plane, line);
    }
    fill.setColor(rgba(mine && !o.ring ? AMBER : body, alpha * (night ? 0.42 : 0.96)));
    c.drawPath(kit.plane, fill);
    if (night || dusk) {
      for (const [x, y, r, col] of [[-9, 3.2, 1.5, [1, 0.35, 0.31]], [9, 3.2, 1.5, [0.32, 0.94, 0.54]], [0, 9.4, 1.2, [1, 1, 1]]] as const) {
        fill.setColor(rgba(col as unknown as number[], alpha * 0.25)); c.drawCircle(x, y, (r * 2.4) / Math.sqrt(k), fill);
        fill.setColor(rgba(col as unknown as number[], alpha)); c.drawCircle(x, y, r / Math.sqrt(k), fill);
      }
    }
    c.restore();
    if (mine && o.ring) { line.setColor(rgba(AMBER, alpha)); line.setStrokeWidth(2); c.drawCircle(q.x, q.y, 17, line); }
  }
}

// Where a pass will start: a hollow, dashed ring. Never a second aircraft.
export function paintOpening(c: SkCanvas, cam: Camera, dir: number[]) {
  'worklet';
  const q = project(cam, dir[0], dir[1], dir[2], {}) as any;
  if (!q.ok || q.x < -20 || q.y < -20 || q.x > cam.width + 20 || q.y > cam.height + 20) return;
  const line = Skia.Paint();
  line.setAntiAlias(true); line.setStyle(PaintStyle.Stroke); line.setStrokeWidth(2); line.setColor(rgba(AMBER, 1));
  line.setPathEffect(Skia.PathEffect.MakeDash([5, 4.7], 0));
  c.drawCircle(q.x, q.y, 17, line);
}
