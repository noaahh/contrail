// A flight's trail: the line through the positions of its last MAX_FIXES fixes. A fix that carries
// on in a straight line (same reported track and climb rate as the segment it extends, and on that
// segment's line) moves the segment's end instead of adding a vertex, so a straight flight needs two
// vertices instead of a hundred and the line looks the same. The start is cut at the time of the
// oldest of the last MAX_FIXES fixes, as before, by sliding the first vertex along its segment.
// Fewer vertices also mean less to project and draw every frame.
export const MAX_FIXES = 100;
const TRACK_DEG = 0.5, VS_MS = 1; // what still counts as the same straight segment
const LINE_M = 10, LINE_SHARE = 0.001; // how far the replaced end may sit off the new straight line

export const createTrail = () => ({ points: [], times: [], fixTimes: [], seg: null });

const angle = (a, b) => Math.abs(((b - a + 540) % 360) - 180);

// Distance of b from the line through a and c (all {x, y, z}), and the length a-c.
function offLine(a, b, c) {
  const ux = c.x - a.x, uy = c.y - a.y, uz = c.z - a.z, len = Math.hypot(ux, uy, uz);
  if (!len) return [Infinity, 0];
  const vx = b.x - a.x, vy = b.y - a.y, vz = b.z - a.z;
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  return [Math.hypot(cx, cy, cz) / len, len];
}

// fix: { t (ms), track (deg), vs (m/s), known }; at: its position {x, y, z} (and lat, lon, alt if
// given, slid along with it), kept by the trail.
// Returns true when the number of vertices changed.
export function addFix(trail, fix, at) {
  const { points, times, fixTimes } = trail, n = points.length;
  fixTimes.push(fix.t);
  if (fixTimes.length > MAX_FIXES) fixTimes.shift();
  let grew = false;
  const seg = trail.seg;
  if (n >= 2 && seg && fix.known && angle(seg.track, fix.track) <= TRACK_DEG && Math.abs(seg.vs - fix.vs) <= VS_MS) {
    const [off, len] = offLine(points[n - 2], points[n - 1], at);
    if (off <= LINE_M + LINE_SHARE * len) {
      points[n - 1] = at; times[n - 1] = fix.t;
    } else grew = true;
  } else grew = true;
  if (grew) {
    points.push(at); times.push(fix.t);
    trail.seg = fix.known ? { track: fix.track, vs: fix.vs } : null;
  }
  // Cut the start at the oldest fix still in the window.
  const cutoff = fixTimes[0];
  let cut = false;
  while (times.length > 2 && times[1] <= cutoff) { points.shift(); times.shift(); cut = true; }
  if (times.length >= 2 && times[0] < cutoff) {
    const k = (cutoff - times[0]) / (times[1] - times[0]), a = points[0], b = points[1];
    for (const c of ['x', 'y', 'z', 'lat', 'lon', 'alt']) if (c in a) a[c] += (b[c] - a[c]) * k; // in place
    times[0] = cutoff;
  }
  return grew || cut;
}
