// The sky view's projection: directions seen from where you stand (east, north, up) to screen
// pixels and back. One family covers both candidates: k = 0 is the rectilinear perspective
// (straight horizon, stretched edges when wide), k = 1 the stereographic (conformal, fine at the
// zenith and very wide, but the horizon bows when you look up). The view blends with the field
// of view (lensFor): perspective while narrow, stereographic as it widens.
const RAD = Math.PI / 180;

// Unit vector (east, north, up) for an azimuth and elevation in degrees.
export function dirOf(az, el, out = [0, 0, 0]) {
  const a = az * RAD, e = el * RAD, c = Math.cos(e);
  out[0] = Math.sin(a) * c; out[1] = Math.cos(a) * c; out[2] = Math.sin(e);
  return out;
}
export const azOf = (x, y) => ((Math.atan2(x, y) / RAD) + 360) % 360;
export const elOf = (x, y, z) => Math.atan2(z, Math.hypot(x, y)) / RAD;

// Projected radius of a direction theta (rad) off the view axis, in units of the lens.
export const radius = (theta, k) => ((1 + k) * Math.sin(theta)) / (Math.cos(theta) + k);

// Lens by field of view (degrees across the longer side of the visible sky): straight lines up to
// 80°, fully stereographic from 140°. In between a little of the stereographic keeps the edges from
// stretching, at the price of a slight bow in the horizon when looking up.
export function lensFor(fov) {
  const t = Math.min(1, Math.max(0, (fov - 80) / 60));
  return t * t * (3 - 2 * t);
}

// view: { heading, pitch, fov (deg, across the width), width, height, k?, top?, bottom? }.
// The field of view is horizontal, so a phone held upright still sees a useful sweep of the
// horizon; the lens follows the longer side of the visible sky, so a tall phone screen gets the
// stereographic's even scale from the horizon up towards the zenith.
// top and bottom: CSS px covered by the overlay; the optical centre sits in the middle of the rest,
// so the default view frames the same sky on a phone with its sheet as on a desktop.
export function createCamera(view) {
  const { heading, pitch, fov, width, height, top = 0, bottom = 0 } = view;
  const k = view.k ?? lensFor(fov * Math.max(1, (height - top - bottom) / width));
  const h = heading * RAD, p = pitch * RAD;
  const sh = Math.sin(h), ch = Math.cos(h), sp = Math.sin(p), cp = Math.cos(p);
  const f = [sh * cp, ch * cp, sp], r = [ch, -sh, 0], u = [-sh * sp, -ch * sp, cp];
  const scale = width / 2 / radius((fov / 2) * RAD, k);
  return { heading, pitch, fov, width, height, top, bottom, k, f, r, u, scale, cx: width / 2, cy: (top + height - bottom) / 2 };
}

// ENU direction (any length) -> screen. out: { x, y, z: cosine to the view axis, ok: drawable }.
// cam.r[2] is 0 for a level camera; the phone app rolls its camera with the phone.
export function project(cam, x, y, z, out = {}) {
  const n = Math.hypot(x, y, z) || 1;
  const cx = (x * cam.r[0] + y * cam.r[1] + z * cam.r[2]) / n;
  const cy = (x * cam.u[0] + y * cam.u[1] + z * cam.u[2]) / n;
  const cz = (x * cam.f[0] + y * cam.f[1] + z * cam.f[2]) / n;
  const d = cz + cam.k, s = (1 + cam.k) * cam.scale / d;
  out.ok = d > (cam.k ? 0.02 : 0.01);
  out.x = cam.cx + cx * s;
  out.y = cam.cy - cy * s;
  out.z = cz;
  return out;
}
export const projectAzEl = (cam, az, el, out) => { const d = dirOf(az, el); return project(cam, d[0], d[1], d[2], out); };

// Screen -> ENU unit direction.
export function unproject(cam, sx, sy, out = [0, 0, 0]) {
  const a = (sx - cam.cx) / cam.scale / (1 + cam.k), b = (cam.cy - sy) / cam.scale / (1 + cam.k);
  const rho2 = a * a + b * b, k = cam.k;
  const cz = (-rho2 * k + Math.sqrt(1 + rho2 * (1 - k * k))) / (rho2 + 1);
  const cx = a * (cz + k), cy = b * (cz + k);
  for (let i = 0; i < 3; i++) out[i] = cx * cam.r[i] + cy * cam.u[i] + cz * cam.f[i];
  return out;
}

// Is a projected point on screen, inside the sky not covered by the overlay, less margin px?
export const onScreen = (cam, p, margin = 0) => p.ok && p.x >= -margin && p.x <= cam.width + margin
  && p.y >= cam.top - margin && p.y <= cam.height - cam.bottom + margin;

// Pixels per degree at the centre of the view (for sizes that follow the zoom).
export const pxPerDeg = (cam) => cam.scale * radius(RAD, cam.k);
