import { R_EARTH as R } from './geo.js';
import { closestApproach } from './predict.js';
import { sightAngle } from './horizon.js';

const RAD = Math.PI / 180;

// When you can see a plane on its way over: the stretch of its straight-line track that clears
// the hills, the blocked sectors and minElev, sampled along the track rather than judged at the
// closest point only. A pass hidden at its closest still counts when it shows for minS or more
// before or after. Only the part of the track that can rise above minElev is sampled, with at most
// samples + 1 calls to see(), so the cost per plane is bounded.
// home, p: as closestApproach. see(bearing, elevation, ground distance in m): can that point be seen. Times are
// seconds after p's fix, sampled from `from` to `to`. Returns null, or { start, end, best,
// elevation, bearing, startElevation, startBearing }: the run of visible samples with the highest
// point, best when it is highest, where to look then, and where it comes into sight.
export function viewingWindow(home, p, see, { from = 0, to = 1200, minElev = 0, minS = 15, span = 300, samples = 90 } = {}) {
  if (!p.gs) return null;
  const c = closestApproach(home, p);
  const reach = Math.max(0, c.alt - home.alt) / Math.tan(Math.max(minElev, 2) * RAD); // further out it is too low
  if (c.dist >= reach) return null;
  const half = Math.min(span, Math.sqrt(reach * reach - c.dist * c.dist) / p.gs + 10);
  const t0 = Math.max(from, c.t - half), t1 = Math.min(to, c.t + half);
  if (t1 <= t0) return null;
  const n = Math.max(1, Math.min(samples, Math.ceil((t1 - t0) / 2)));
  const x = (p.lon - home.lon) * RAD * R * Math.cos(home.lat * RAD), y = (p.lat - home.lat) * RAD * R;
  const vx = p.gs * Math.sin(p.track * RAD), vy = p.gs * Math.cos(p.track * RAD), vs = p.vs || 0;
  let best = null, run = null;
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n, px = x + vx * t, py = y + vy * t, hd = Math.hypot(px, py);
    const alt = Math.max(home.alt, p.alt + vs * Math.max(-120, Math.min(t, 120))); // as closestApproach
    const el = sightAngle(alt - home.alt, hd), az = (Math.atan2(px, py) / RAD + 360) % 360;
    if (see(az, el, hd)) {
      run ??= { start: t, end: t, best: t, elevation: el, bearing: az, startElevation: el, startBearing: az };
      run.end = t;
      if (el > run.elevation) Object.assign(run, { best: t, elevation: el, bearing: az });
    }
    if (run && (run.end !== t || i === n)) {
      const holdsClosest = run.start <= c.t && run.end >= c.t;
      if ((run.end - run.start >= minS || holdsClosest) && (!best || run.elevation > best.elevation)) best = run;
      run = null;
    }
  }
  return best;
}

// Keep a late opening even after closest approach. A receding plane with an
// unobstructed view must not keep jumping ahead of all the upcoming passes.
export function keepPass(c, w, see) {
  if (c.t <= -30) return !!w && (w.best > 0 || (w.end > 0 && !see(c.bearing, c.elevation, c.dist)));
  return !!w || see(c.bearing, c.elevation, c.dist);
}
