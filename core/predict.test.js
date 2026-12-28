import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { along, bearing } from './geo.js';
import { closestApproach, ROUTE_FIT, routeFit, routeProgress, visible } from './predict.js';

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

test('route progress: endpoints, a quarter of the way, and antipodal points', () => {
  const zrh = { lat: 47.46, lon: 8.55 }, lhr = { lat: 51.47, lon: -0.45 };
  assert.equal(routeProgress(zrh, lhr, zrh), 0);
  assert.equal(routeProgress(zrh, lhr, lhr), 1);
  const q = { lat: zrh.lat + (lhr.lat - zrh.lat) / 4, lon: zrh.lon + (lhr.lon - zrh.lon) / 4 };
  assert.ok(Math.abs(routeProgress(zrh, lhr, q) - 0.25) < 0.02);
  assert.ok(Number.isFinite(routeProgress({ lat: 0, lon: 0 }, { lat: 0, lon: 180 }, { lat: 0, lon: 180 })));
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

// --- the route on file and the flight ---
const LIS = { lat: 38.774, lon: -9.134 }, GVA = { lat: 46.238, lon: 6.109 }, ZRH = { lat: 47.458, lon: 8.555 }, BSL = { lat: 47.59, lon: 7.529 };
// A plane km from a place in a direction, flying on `track`.
const near = (o, deg, km, more) => ({ ...along(o.lat, o.lon, deg, km * 1000), track: 60, vs: 0, altFt: 36000, turning: false, ...more });
// Fix after fix; what is said after each.
const watch = (from, to, fixes, was = null) => fixes.map((p) => (was = routeFit(was, from, to, p)).fit);
const same = (p, n = 4) => Array(n).fill(p);

test('Lisbon to Geneva, but climbing 2,900 ft/min through FL146: it has just taken off from there', () => {
  const up = { vs: 2900, altFt: 14600 };
  assert.deepEqual(watch(LIS, GVA, same(near(GVA, 60, 35, { ...up, track: 60 }))), Array(4).fill('climbing'));
  // Further on it flies away from it, and then it is nowhere near the way.
  assert.deepEqual(watch(LIS, GVA, same(near(GVA, 60, 80, { ...up, track: 60 }))), [null, 'away', 'away', 'away']);
  assert.equal(watch(LIS, GVA, [near(GVA, 60, 260, { ...up, track: 60 })])[0], 'position');
});

test('a normal departure fits from the first fix, whichever way the runway points', () => {
  for (const [from, to] of [[LIS, GVA], [ZRH, GVA], [ZRH, LIS], [GVA, ZRH], [ZRH, BSL]]) {
    const way = bearing(from, to);
    for (let off = -180; off < 180; off += 30) for (const km of [3, 15, 30, 60, 95]) {
      const p = near(from, way + off * Math.max(0, 1 - km / 60), km, { track: way + off * (km < 40 ? 1 : 0.4), vs: 2900, altFt: 1000 + km * 220 });
      for (const fit of watch(from, to, same(p))) assert.equal(fit, 'ok', `${off} ${km}`);
      for (const fit of watch(from, to, same({ ...p, turning: true }))) assert.equal(fit, null);
    }
  }
});

test('on its way and down again: cruise, descent, downwind and final', () => {
  const way = bearing(LIS, GVA);
  assert.deepEqual(watch(LIS, GVA, [300, 700, 1100].map((km) => near(LIS, way, km, { track: way }))), ['ok', 'ok', 'ok']);
  const down = { vs: -1500, altFt: 9000 }, seen = watch(LIS, GVA, [
    near(GVA, 240, 90, { ...down, track: 60, altFt: 18000 }), near(GVA, 240, 40, { ...down, track: 60 }), near(GVA, 330, 20, { ...down, track: 50 }),
    near(GVA, 20, 22, { ...down, track: 45 }), near(GVA, 40, 28, { ...down, track: 135, turning: true }), near(GVA, 45, 20, { ...down, track: 225 }), near(GVA, 45, 6, { ...down, track: 225 })]);
  assert.ok(seen.every((x) => x === 'ok' || x === null), seen.join());
});

test('a hold: neither the turns nor the way back out say anything', () => {
  const at = near(GVA, 240, 60, { track: 240, vs: 0, altFt: 12000 });
  assert.deepEqual(watch(LIS, GVA, [...same({ ...at, turning: true }, 2), ...same(at, 6), { ...at, vs: -1000 }]), Array(9).fill(null));
});

test('a go-around climbs near the destination, and is known by having come down first', () => {
  const down = near(GVA, 225, 12, { track: 45, vs: -800, altFt: 4000 }), up = near(GVA, 45, 8, { track: 45, vs: 2500, altFt: 5000 });
  const seen = watch(LIS, GVA, [down, down, up, up, near(GVA, 45, 25, { track: 45, vs: 1800, altFt: 7000 }), near(GVA, 45, 30, { track: 45, altFt: 7000 })]);
  assert.deepEqual(seen, ['ok', 'ok', null, null, null, null]);
});

test('nothing to check it with: no verdict, however it climbs', () => {
  const p = near(GVA, 60, 35, { vs: 2900, altFt: 14600 }), nowhere = { lat: null, lon: undefined };
  for (const [from, to] of [[nowhere, GVA], [LIS, nowhere], [null, GVA], [LIS, undefined], [GVA, GVA], [GVA, along(GVA.lat, GVA.lon, 90, 20000)]]) assert.deepEqual(watch(from, to, same(p)), Array(4).fill(null));
  assert.deepEqual(watch(LIS, GVA, same({ ...p, track: null })), Array(4).fill(null));
});

test('three fitting fixes in a row bring the route back, and a turn does not count', () => {
  const bad = near(GVA, 60, 35, { vs: 2900, altFt: 14600 }), good = near(GVA, 240, 200, { track: 60 }), turn = { ...good, turning: true };
  assert.equal(ROUTE_FIT.FIXES, 3);
  assert.deepEqual(watch(LIS, GVA, [bad, good, good, turn, good, good, good]), ['climbing', 'climbing', 'climbing', 'climbing', 'climbing', 'climbing', 'ok']);
  assert.deepEqual(watch(LIS, GVA, [good, turn, good, good, good]), ['ok', null, null, null, 'ok']);
});
