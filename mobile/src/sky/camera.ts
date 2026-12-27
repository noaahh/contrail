import { createCamera, dirOf, elOf, project, radius, unproject } from '@core/projection.js';
import { wrap180 } from '@core/view.js';

// Looking around: how fingers, targets and the phone itself move the camera. Everything here runs
// on the UI thread, and angles are degrees. `fov` is the vertical field over the whole screen.
export type View = { heading: number; pitch: number; fov: number };
export type Frame = { width: number; height: number; top: number; bottom: number }; // top, bottom: covered points
export type Vec3 = [number, number, number];
export type Camera = {
  heading: number; pitch: number; fov: number; width: number; height: number; top: number; bottom: number;
  k: number; f: number[]; r: number[]; u: number[]; scale: number; cx: number; cy: number;
};

export const FOV = 86, FOV_MIN = 32, FOV_MAX = 105, PITCH = 23, PITCH_MIN = -8, PITCH_MAX = 90;
const RAD = Math.PI / 180;
export const clamp = (v: number, lo: number, hi: number) => { 'worklet'; return Math.min(hi, Math.max(lo, v)); };
export const wrap360 = (d: number) => { 'worklet'; return ((d % 360) + 360) % 360; };

function lens(fov: number) {
  'worklet';
  const t = clamp((fov - 40) / 60, 0, 1);
  return t * t * (3 - 2 * t);
}

// The lens bends by the field alone, so it does not change while the sheet moves. The field spans
// the whole height, and the axis goes through the middle of what the sheet leaves free.
export function cameraOf(v: View, frame: Frame): Camera {
  'worklet';
  const k = lens(v.fov);
  const cam = createCamera({ heading: v.heading, pitch: v.pitch, fov: 60, k, ...frame } as any) as Camera;
  cam.fov = v.fov;
  cam.scale = frame.height / 2 / radius((v.fov / 2) * RAD, k);
  return cam;
}

// The camera a phone is: along its back, rolled as it is held. q turns the phone's axes into
// Core Motion's true north frame (x north, y west, z up); a level phone gives a level camera.
export type Quat = { x: number; y: number; z: number; w: number };
export function phoneAxes(q: Quat): { f: Vec3; r: Vec3; u: Vec3 } {
  'worklet';
  const { x, y, z, w } = q;
  // The columns of the rotation, each as [north, west, up], turned into [east, north, up].
  const enu = (n: number, we: number, up: number): Vec3 => { 'worklet'; return [-we, n, up]; };
  const r = enu(1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w));
  const u = enu(2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w));
  const b = enu(2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y));
  return { f: [-b[0], -b[1], -b[2]], r, u };
}
export function phoneCamera(q: Quat, fov: number, frame: Frame): Camera {
  'worklet';
  const { f, r, u } = phoneAxes(q), cam = cameraOf({ heading: 0, pitch: 0, fov }, frame);
  cam.f = f; cam.r = r; cam.u = u;
  cam.pitch = Math.asin(clamp(f[2], -1, 1)) / RAD;
  cam.heading = Math.abs(cam.pitch) < 85 ? wrap360(Math.atan2(f[0], f[1]) / RAD) : wrap360(Math.atan2(r[1], r[0]) / -RAD);
  return cam;
}
// The shortest way from one attitude to another, t of it.
export function slerp(a: Quat, b: Quat, t: number): Quat {
  'worklet';
  let d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const s = d < 0 ? -1 : 1;
  d = Math.min(1, d * s);
  const th = Math.acos(d), n = Math.sin(th);
  const p = n < 1e-5 ? 1 - t : Math.sin((1 - t) * th) / n, q = (n < 1e-5 ? t : Math.sin(t * th) / n) * s;
  const x = a.x * p + b.x * q, y = a.y * p + b.y * q, z = a.z * p + b.z * q, w = a.w * p + b.w * q, l = Math.hypot(x, y, z, w) || 1;
  return { x: x / l, y: y / l, z: z / l, w: w / l };
}
// The attitude that looks along a level view, to start from when the phone takes over.
export function quatOf(v: { heading: number; pitch: number }): Quat {
  'worklet';
  const h = (90 - v.heading) * RAD / 2, p = (v.pitch + 90) * RAD / 2; // yaw about up, then tilt about the phone's x
  // The phone's x points right: east is -90 degrees of yaw from north.
  const a = h - Math.PI / 2;
  const cz = Math.cos(a), sz = Math.sin(a), cx = Math.cos(p), sx = Math.sin(p);
  return { x: cz * sx, y: sz * sx, z: sz * cx, w: cz * cx };
}

// Heading and pitch that put the direction d of the sky at a point of the screen. Exact, except
// that the pitch stays in range and the heading turns at most `most` degrees: near the zenith a
// small movement would otherwise spin the sky.
function place(v: View, frame: Frame, d: number[], x: number, y: number, most = 360): View {
  'worklet';
  const level = cameraOf({ heading: 0, pitch: 0, fov: v.fov }, frame);
  const [a, c, b] = unproject(level, x, y) as Vec3; // right, ahead, up of the screen point
  const up = d[2] / (Math.hypot(d[0], d[1], d[2]) || 1), R = Math.hypot(b, c), phi = Math.atan2(b, c);
  const s = Math.asin(clamp(up / (R || 1), -1, 1));
  // Two pitches do it, one tipped over backwards: the one closer to where the camera is.
  const p1 = (s - phi) / RAD, p2 = (Math.PI - s - phi) / RAD;
  const pitch = clamp(Math.abs(wrap180(p1 - v.pitch)) <= Math.abs(wrap180(p2 - v.pitch)) ? wrap180(p1) : wrap180(p2), PITCH_MIN, PITCH_MAX);
  const cp = Math.cos(pitch * RAD), sp = Math.sin(pitch * RAD);
  const heading = (Math.atan2(d[0], d[1]) - Math.atan2(a, c * cp - b * sp)) / RAD;
  return { heading: wrap360(v.heading + clamp(wrap180(heading - v.heading), -most, most)), pitch, fov: v.fov };
}

const pxPerDeg = (cam: Camera) => { 'worklet'; return cam.scale * RAD; };

// The finger at (x, y) moved by (dx, dy): the sky under it comes along.
export function drag(v: View, frame: Frame, x: number, y: number, dx: number, dy: number): View {
  'worklet';
  if (!dx && !dy) return v;
  const cam = cameraOf(v, frame), d = unproject(cam, x - dx, y - dy) as Vec3;
  const most = (Math.hypot(dx, dy) / pxPerDeg(cam) / Math.cos(Math.min(75, Math.abs(v.pitch)) * RAD)) * 1.5;
  return place(v, frame, d, x, y, most);
}
// Pinched by a factor about (x, y): the star between the fingers stays there.
export function pinch(v: View, frame: Frame, x: number, y: number, factor: number): View {
  'worklet';
  const fov = clamp(v.fov / factor, FOV_MIN, FOV_MAX);
  if (fov === v.fov) return v;
  const d = unproject(cameraOf(v, frame), x, y) as Vec3;
  return place({ ...v, fov }, frame, d, x, y, 20);
}

// Speed left after ms of coasting; it ends below 5 points a second or after 600 ms.
export const coast = (speed: number, ms: number) => { 'worklet'; const s = speed * Math.pow(0.998, ms); return Math.abs(s) < 5 || ms > 600 ? 0 : s; };

// The view that shows a direction well: the usual tilt, changed only as far as needed to keep it
// `pad` points inside what is not covered.
export function frameOn(az: number, el: number, frame: Frame, fov = FOV, pad = 40): View {
  'worklet';
  const cam = cameraOf({ heading: 0, pitch: PITCH, fov }, frame), p = project(cam, ...(dirOf(0, el) as Vec3), {}) as { y: number; ok: boolean };
  const lo = frame.top + pad, hi = frame.height - frame.bottom - pad;
  const y = clamp(p.ok ? p.y : el > PITCH ? -Infinity : Infinity, lo, hi);
  if (p.ok && y === p.y) return { heading: wrap360(az), pitch: PITCH, fov };
  return { ...place({ heading: 0, pitch: PITCH, fov }, frame, dirOf(0, el) as Vec3, frame.width / 2, y), heading: wrap360(az) };
}

// Between two views, the short way round.
export function between(a: View, b: View, t: number): View {
  'worklet';
  return { heading: wrap360(a.heading + wrap180(b.heading - a.heading) * t), pitch: a.pitch + (b.pitch - a.pitch) * t, fov: a.fov + (b.fov - a.fov) * t };
}

// How far a direction is off an axis, and where: `right` and `up` are degrees on the screen's own
// axes, `error` the angle between the two. Used by Find and by anything that asks what the phone
// points at.
export function offAxis(cam: Pick<Camera, 'f' | 'r' | 'u'>, d: number[]): { error: number; right: number; up: number } {
  'worklet';
  const n = Math.hypot(d[0], d[1], d[2]) || 1;
  const dot = (v: number[]) => { 'worklet'; return clamp((d[0] * v[0] + d[1] * v[1] + d[2] * v[2]) / n, -1, 1); };
  const x = dot(cam.r), y = dot(cam.u), z = dot(cam.f);
  return { error: Math.acos(z) / RAD, right: Math.atan2(x, z) / RAD, up: Math.atan2(y, Math.hypot(x, z)) / RAD };
}

// The nearest of several directions to an axis, within `most` degrees. Ties (within half a degree)
// go to the closer one.
export function nearestTo<T extends { dir: number[]; dist: number }>(axis: number[], list: T[], most: number): T | null {
  'worklet';
  let best: T | null = null, bestA = most;
  for (const p of list) {
    const n = Math.hypot(p.dir[0], p.dir[1], p.dir[2]) || 1;
    const a = Math.acos(clamp((p.dir[0] * axis[0] + p.dir[1] * axis[1] + p.dir[2] * axis[2]) / n, -1, 1)) / RAD;
    if (a > most) continue;
    if (!best || a < bestA - 0.5 || (a <= bestA + 0.5 && p.dist < best.dist)) { best = p; bestA = a; }
  }
  return best;
}
export const elevationOf = (d: number[]) => { 'worklet'; return elOf(d[0], d[1], d[2]); };
