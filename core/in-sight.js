// What your hills hide, on the ground: how far out a plane at a given height can still be seen from
// where you stand, and the way a plane takes across your sky.
import { along, R_EARTH } from './geo.js';
import { blockedAt, K_REFRACTION, sightAngle, skylineAt } from './horizon.js';

const RAD = Math.PI / 180;
export const LINE_STEP = 0.5; // deg between the points of a line
const FROM_M = 500, TO_M = 200000, GROW = 1.01;

// The heights that get a line, m above sea: three of them, the lowest well above your eye.
const HEIGHTS = [1500, 2500, 4000, 6000, 8000], ABOVE_M = 1000;
export const lineHeights = (eye) => HEIGHTS.filter((h) => h >= eye + ABOVE_M).slice(0, 3);

// How high (m, same datum as eye) a plane has to be at azimuth az and ground distance d (m) for you to
// see it over the hills in front of it and the blocked sectors.
export function heightNeeded(h, blocked, eye, az, d) {
  const el = Math.max(skylineAt(h, az, d), blockedAt(blocked, az));
  return eye + d * Math.tan(el * RAD) + (d * d * (1 - K_REFRACTION)) / (2 * R_EARTH);
}

// For each height, how far you can see a plane up there in every direction: a Float64Array of metres, one
// every LINE_STEP degrees from north. Once a hill hides that height, it stays hidden behind it.
export function sightLines(h, { blocked, eye, heights }) {
  const n = Math.round(360 / LINE_STEP), out = heights.map(() => new Float64Array(n).fill(TO_M));
  const order = heights.map((_, i) => i).sort((a, b) => heights[a] - heights[b]);
  for (let i = 0; i < n; i++) {
    const az = i * LINE_STEP;
    let k = 0;
    for (let d = FROM_M; d <= TO_M && k < order.length; d *= GROW) {
      const need = heightNeeded(h, blocked, eye, az, d);
      while (k < order.length && need > heights[order[k]]) out[order[k++]][i] = d;
    }
  }
  return out;
}
export const linePoints = (home, line) => Array.from(line, (d, i) => along(home.lat, home.lon, i * LINE_STEP, d));

// A plane's straight way on, seen from home (tracker.js home, fix p with its height on the same datum):
// where it stands in the sky every few seconds from `from` to `to`, s after the fix.
export function wayAcross(home, p, from, to, points = 60) {
  const x = (p.lon - home.lon) * RAD * R_EARTH * Math.cos(home.lat * RAD), y = (p.lat - home.lat) * RAD * R_EARTH;
  const vx = p.gs * Math.sin(p.track * RAD), vy = p.gs * Math.cos(p.track * RAD), out = [];
  for (let i = 0; i <= points; i++) {
    const t = from + ((to - from) * i) / points, px = x + vx * t, py = y + vy * t;
    out.push({ t, az: (Math.atan2(px, py) / RAD + 360) % 360, el: sightAngle(p.alt + (p.vs || 0) * Math.min(t, 120) - home.alt, Math.hypot(px, py)) });
  }
  return out;
}

// Runs of points that do not jump over north, so each can be drawn as one line on the unrolled horizon.
export function unrolled(points) {
  const out = [];
  for (const p of points) {
    const run = out.at(-1);
    if (run && Math.abs(run.at(-1).az - p.az) < 180) run.push(p); else out.push([p]);
  }
  return out;
}
