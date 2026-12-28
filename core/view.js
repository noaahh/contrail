// Geometry of the overlay on the sky view, in degrees: whether a direction is in view and which way
// to turn to see it, the radar disc, and whether the view has drifted from its default.
import { createCamera, dirOf, elOf, onScreen, project, unproject } from './projection.js';

export const wrap180 = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

// Where to point someone at a direction that is off screen. cam: projection.js camera.
// Returns null when it is in view (inside the visible sky less `margin`, a share of the half-size),
// else { side: 'left' | 'right' | 'top' | 'bottom', turn: deg to the right (- left), look: deg up (- down) }.
export function edgePointer(cam, bearing, elevation, margin = 0.1) {
  const p = project(cam, ...dirOf(bearing, elevation), {});
  const hw = cam.width / 2, hh = (cam.height - cam.top - cam.bottom) / 2;
  if (onScreen(cam, p, -margin * Math.min(hw, hh))) return null;
  const turn = Math.round(wrap180(bearing - cam.heading)), look = Math.round(elevation - cam.pitch);
  // Behind you or far to a side: left or right. Ahead but above or below the screen: top or bottom.
  const sx = (p.x - cam.cx) / hw, sy = (cam.cy - p.y) / hh;
  const side = !p.ok || p.z <= 0 || Math.abs(sx) >= Math.abs(sy) ? (turn < 0 ? 'left' : 'right') : sy > 0 ? 'top' : 'bottom';
  return { side, turn, look };
}

// The words on a pointer: "110° right", "look up 40°".
export function pointerWords({ side, turn, look }) {
  if (side === 'top') return `look up ${Math.abs(look)}°`;
  if (side === 'bottom') return `look down ${Math.abs(look)}°`;
  return `${Math.abs(turn)}° ${turn < 0 ? 'left' : 'right'}`;
}

// Radar disc: a plane at bearing/dist (m) on a disc of radius r px showing rangeM, centre at (r, r),
// north up. null beyond the range.
export function discPoint(bearing, dist, rangeM, r) {
  if (dist > rangeM) return null;
  const k = (dist / rangeM) * r, RAD = Math.PI / 180;
  return { x: r + Math.sin(bearing * RAD) * k, y: r - Math.cos(bearing * RAD) * k };
}

// The view wedge on the disc: start and end angles for canvas arc() (0 = east, clockwise).
export function discWedge(heading, hfovDeg) {
  const RAD = Math.PI / 180, mid = (heading - 90) * RAD, half = (hfovDeg / 2) * RAD;
  return [mid - half, mid + half];
}

// --- framing: where the horizon sits ---------------------------------------------------------
// The sky is the subject: the default view puts the horizon low, with just enough ground for the
// compass, the radar disc and the controls that stand on it.

// The screen row (CSS px) for the horizon in the default view. layout: { height, top, rest (the
// bottom inset at rest: the phone's sheet peeking), disc ({ y } of the radar disc or null), phone }.
// Desktop: the lower fifth. Phone: just above the radar disc, which stands on the sheet.
export function homeHorizonRow({ height, top = 0, rest = 0, disc = null, phone = false }) {
  const floor = top + (height - top - rest) * 0.55; // never more than about half the visible sky as ground
  const row = phone ? (disc && disc.y > floor ? disc.y - 14 : height - rest - 110) : Math.min(height * 0.8, height - rest - 40);
  return Math.max(floor, row);
}

// The pitch (deg) that puts the horizon straight ahead at screen row y, for a view of this size,
// field of view and insets (see projection.js createCamera). Higher pitch, lower horizon.
export function pitchForHorizon(view, y) {
  let lo = -20, hi = 80;
  const p = {}, ahead = dirOf(0, 0);
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    project(createCamera({ ...view, heading: 0, pitch: mid }), ...ahead, p);
    if (!p.ok || p.y > y) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

// Pitch to watch something at elevation el (a followed or turned-to plane): centred when it is
// high, but never lower than the default (home) so a low plane does not drag the ground up the
// screen, as long as the plane then stays clear of the bottom fifth of the visible sky.
// cam: the current camera (for the room below its centre).
export function framePitch(el, home, cam) {
  const level = createCamera({ ...cam, heading: 0, pitch: 0 });
  const row = cam.height - cam.bottom - 0.2 * (cam.height - cam.top - cam.bottom);
  const room = -elOf(...unproject(level, level.cx, row));
  return Math.max(el, Math.min(home, el + room));
}

// Has the view drifted far from the default (zoomed in, or looking steeply up or down)?
export const offDefault = ({ pitch, fov }, { pitch: p0, fov: f0 }) => Math.abs(pitch - p0) > 25 || Math.abs(fov / f0 - 1) > 0.15;
