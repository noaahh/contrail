import { expect, test } from 'bun:test';
import { along, createFrame } from './geo.js';
import { azOf, elOf } from './projection.js';

const frame = createFrame(47.3779, 8.5403, 460);

test('a point due north is north, and the earth curves away under it', () => {
  const p = along(47.3779, 8.5403, 0, 100000), v = frame.toEnu(p.lat, p.lon, 460);
  expect(Math.abs(v[0])).toBeLessThan(1);
  expect(v[1]).toBeGreaterThan(99800); expect(v[1]).toBeLessThan(100200);
  expect(v[2]).toBeCloseTo(-785, -1); // d²/2R
});

test('a plane 10 km east at 3 km is 16.7° up, overhead is 90°', () => {
  const p = along(47.3779, 8.5403, 90, 10000), v = frame.toEnu(p.lat, p.lon, 460 + 3000);
  expect(azOf(v[0], v[1])).toBeCloseTo(90, 0);
  expect(elOf(...v)).toBeCloseTo(Math.atan2(3000 - 7.8, 10000) * 180 / Math.PI, 0); // along() is spherical, the frame ellipsoidal
  expect(elOf(...frame.toEnu(47.3779, 8.5403, 1460))).toBeCloseTo(90, 6);
});

test('along: there and back again', () => {
  const p = along(47, 8, 137, 18000), q = along(p.lat, p.lon, 137 + 180 + 0.13, 18000);
  expect(Math.abs(q.lat - 47)).toBeLessThan(1e-4); expect(Math.abs(q.lon - 8)).toBeLessThan(1e-3);
});
