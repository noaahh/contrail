import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { closestApproach, routeProgress, visible } from './predict.js';

const home = { lat: 47.3779, lon: 8.5403, alt: 450 };
const north = (lat, lon) => ({ lat, lon, alt: 3450, gs: 100, track: 0 });

test('plane 10 km south flying north passes overhead in ~100 s', () => {
  const c = closestApproach(home, north(home.lat - 10000 / 111195, home.lon));
  assert.ok(Math.abs(c.t - 100) < 1, c.t);
  assert.ok(c.dist < 10);
  assert.ok(c.elevation > 89);
});

test('offset 2 km east passes 2 km away, to the east', () => {
  const dLon = 2000 / (111195 * Math.cos(home.lat * Math.PI / 180));
  const c = closestApproach(home, north(home.lat - 0.05, home.lon + dLon));
  assert.ok(Math.abs(c.dist - 2000) < 5, c.dist);
  assert.ok(Math.abs(c.elevation - 56.3) < 0.5, c.elevation); // atan(3000/2000)
});

test('plane flying away has negative time', () => {
  assert.ok(closestApproach(home, north(home.lat + 0.05, home.lon)).t < 0);
});

test('route progress: endpoints and a quarter of the way', () => {
  const zrh = { lat: 47.46, lon: 8.55 }, lhr = { lat: 51.47, lon: -0.45 };
  assert.equal(routeProgress(zrh, lhr, zrh), 0);
  assert.equal(routeProgress(zrh, lhr, lhr), 1);
  const q = { lat: zrh.lat + (lhr.lat - zrh.lat) / 4, lon: zrh.lon + (lhr.lon - zrh.lon) / 4 };
  assert.ok(Math.abs(routeProgress(zrh, lhr, q) - 0.25) < 0.02);
});

test('descent is extrapolated for 2 minutes at most', () => {
  const p = { ...north(home.lat - 0.5, home.lon), alt: 9450, vs: -10 }; // ~55 km out, ~9 min
  const c = closestApproach(home, p);
  assert.ok(c.t > 500);
  assert.ok(Math.abs(c.alt - 8250) < 1, c.alt); // 9450 - 10 * 120
});

test('visible: minimum elevation and blocked sectors, including one across north', () => {
  const blocked = [[280, 340, 8], [350, 10, 20]];
  assert.equal(visible(90, 5, 10), false);
  assert.equal(visible(300, 6, 0, blocked), false);
  assert.equal(visible(300, 9, 0, blocked), true);
  assert.equal(visible(5, 15, 0, blocked), false);
  assert.equal(visible(355, 25, 0, blocked), true);
  assert.equal(visible(180, 5, 0, blocked), true);
  assert.equal(visible(180, 5, 0, blocked, (b, e) => b > 170 && e < 6), false); // behind the hills
});
