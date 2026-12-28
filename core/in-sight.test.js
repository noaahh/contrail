import { expect, test } from 'bun:test';
import { flatHorizon, hiddenBy, NONE, sightAngle } from './horizon.js';
import { heightNeeded, LINE_STEP, lineHeights, linePoints, sightLines, unrolled, wayAcross } from './in-sight.js';
import { distance } from './geo.js';

const EYE = 500, HOME = { lat: 47.3779, lon: 8.5403, alt: EYE };
// Flat country with one ridge, 5° high, 10 km out in the east.
function ridge() {
  const h = flatHorizon(2), n = h.bands[1].angle.length;
  for (let i = 0; i < n; i++) { const az = i * h.azStep; if (az >= 80 && az <= 100) { h.bands[1].angle[i] = 5; h.bands[1].at[i] = 1000; } }
  return h;
}
const at = (line, az) => line[az / LINE_STEP];

test('a plane right at the height needed is where the hills begin to hide it', () => {
  const h = ridge(), d = 30000, need = heightNeeded(h, [], EYE, 90, d);
  expect(need).toBeGreaterThan(EYE + d * Math.tan(5 * Math.PI / 180));
  expect(hiddenBy(h, [], 90, sightAngle(need + 20 - EYE, d), d)).toBe(null);
  expect(hiddenBy(h, [], 90, sightAngle(need - 20 - EYE, d), d)).toBe('hill');
});

test('a line ends behind the ridge where that height goes out of sight, and higher planes show further', () => {
  const [low, high] = sightLines(ridge(), { blocked: [], eye: EYE, heights: [1500, 4000] });
  expect(at(low, 90)).toBeGreaterThan(10000); // not before the ridge itself
  expect(at(low, 90)).toBeLessThan(12500);
  expect(at(high, 90)).toBeGreaterThan(35000);
  expect(at(high, 90)).toBeLessThan(41000);
  expect(at(low, 270)).toBeGreaterThan(100000); // only the curve of the earth there
  for (let i = 0; i < low.length; i++) expect(high[i]).toBeGreaterThanOrEqual(low[i]);
});

test('the order of the heights does not matter', () => {
  const h = ridge(), [a, b] = sightLines(h, { blocked: [], eye: EYE, heights: [1500, 4000] }), [c, d] = sightLines(h, { blocked: [], eye: EYE, heights: [4000, 1500] });
  expect([c, d]).toEqual([b, a]);
});

test('what a building hides counts like a hill', () => {
  const [line] = sightLines(flatHorizon(2), { blocked: [[170, 190, 45]], eye: EYE, heights: [1500] });
  expect(at(line, 180)).toBeLessThan(1100);
  expect(at(line, 160)).toBeGreaterThan(50000);
});

test('lines on the ground, and only heights well above where you stand', () => {
  const points = linePoints(HOME, new Float64Array(4).fill(10000));
  for (const p of points) expect(distance(HOME, p)).toBeCloseTo(10000, 0);
  expect(points[0].lat).toBeGreaterThan(HOME.lat);
  expect(lineHeights(410)).toEqual([1500, 2500, 4000]);
  expect(lineHeights(1600)).toEqual([4000, 6000, 8000]);
});

test('the way across the sky, cut where it crosses north', () => {
  // 10 km north and 10 km west, flying east: right through north after 50 s.
  const m = Math.PI / 180 * 6371000, p = { lat: HOME.lat + 10000 / m, lon: HOME.lon - 10000 / (m * Math.cos(HOME.lat * Math.PI / 180)), alt: 5000, gs: 200, track: 90, vs: 0 };
  const way = wayAcross(HOME, p, 0, 100, 20), runs = unrolled(way);
  expect(way[0].az).toBeCloseTo(315, 0);
  expect(way.at(-1).az).toBeCloseTo(45, 0);
  expect(way[10].el).toBeGreaterThan(way[0].el);
  expect(runs.length).toBe(2);
  expect(runs.flat().length).toBe(21);
});
