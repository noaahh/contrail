// When the scene draws a frame. It draws on demand: when the view moves, new positions arrive or
// the selection changes. Between those, the aircraft still move (dead reckoning), so it also draws
// whenever `renderInterval` seconds have passed: often enough that the fastest aircraft on screen
// moves at most IDLE.pxPerFrame per frame.
export const IDLE = {
  pxPerFrame: 1.5, // on-screen motion of the fastest visible aircraft per idle frame
  minFps: 2,       // floor while visible: the sun, slow traffic and the panel's selection still move
  maxFps: 60,      // a close overhead pass may need this much; an idle phone is capped at 30 anyway
};

// state: { hidden, covered, busy, pxPerS }
//   hidden: page in the background (the render loop is off anyway)
//   covered: the phone sheet covers the sky
//   busy: someone is interacting, flying, following, or the camera is in flight: every frame
//   pxPerS: fastest on-screen aircraft motion, CSS pixels per second, from the last frame
// Returns seconds until the next frame: 0 draws every animation frame, Infinity only on demand.
export function renderInterval({ hidden = false, covered = false, busy = false, pxPerS = 0 }, idle = IDLE) {
  if (hidden) return Infinity;
  if (busy) return 0;
  if (covered) return Infinity;
  const fps = Math.min(idle.maxFps, Math.max(idle.minFps, pxPerS / idle.pxPerFrame));
  return 1 / fps;
}

// Angular speed of a point moving with velocity v (m/s) seen from the origin at offset r (m),
// in radians per second: the part of v across the line of sight, over the distance.
export function angularSpeed(rx, ry, rz, vx, vy, vz) {
  const cx = ry * vz - rz * vy, cy = rz * vx - rx * vz, cz = rx * vy - ry * vx;
  const r2 = rx * rx + ry * ry + rz * rz;
  return r2 ? Math.sqrt(cx * cx + cy * cy + cz * cz) / r2 : 0;
}
