import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { viewingWindow, keepPass } from './windows.js';

const home = { lat: 47.3779, lon: 8.5403, alt: 450 };
const M_LAT = 111195, M_LON = M_LAT * Math.cos(home.lat * Math.PI / 180);
// 10 km south of home and `east` m east, 3 km up, flying north at 100 m/s: closest at 100 s.
const plane = (east = 0) => ({ lat: home.lat - 10000 / M_LAT, lon: home.lon + east / M_LON, alt: 3450, gs: 100, track: 0, vs: 0 });
const above10 = (az, el) => el >= 10;
const counting = (see) => { const f = (...a) => (f.n++, see(...a)); f.n = 0; return f; };

test('an overhead pass is in sight around its closest, best near it', () => {
  const w = viewingWindow(home, plane(), above10, { minElev: 10 });
  assert.ok(w.start === 0 && w.end > 250 && w.end < 290, JSON.stringify(w));
  assert.ok(Math.abs(w.best - 100) < 4, w.best);
  assert.ok(w.elevation > 85, w.elevation);
});

test('a pass hidden at its closest keeps the part before it', () => {
  // 2 km east: closest at 100 s due east, 56° up. The east and north are blocked below 70°.
  const see = (az, el) => el >= 10 && !(az <= 135 && el < 70);
  const w = viewingWindow(home, plane(2000), see, { minElev: 10 });
  assert.ok(w, 'a partial window counts');
  assert.ok(w.end < 100 && w.start === 0, JSON.stringify(w));
  assert.ok(Math.abs(w.best - w.end) < 1, 'highest just before it goes behind the block');
  assert.ok(w.bearing > 135 && w.bearing < 140, w.bearing);
});

test('where it comes into sight is not where it is at its best', () => {
  // 2 km east, seen from 20° up: it opens towards the south, and is best due east.
  const w = viewingWindow(home, plane(2000), (az, el) => el >= 20, { minElev: 20 });
  assert.ok(w.start > 0 && w.startElevation >= 20 && w.startElevation < 23, JSON.stringify(w));
  assert.ok(w.startBearing > 155 && w.startBearing < 175 && Math.abs(w.bearing - 90) < 8, JSON.stringify(w));
});

test('a glimpse shorter than minS is not a window', () => {
  const see = (az, el) => el >= 10 && az > 163 && az < 165; // about 9 s of it
  assert.equal(viewingWindow(home, plane(2000), see, { minElev: 10 }), null);
  assert.ok(viewingWindow(home, plane(2000), see, { minElev: 10, minS: 5 }));
});

test('the work is bounded, and none at all for a plane that never rises above minElev', () => {
  const see = counting(() => false);
  assert.equal(viewingWindow(home, plane(), see, { minElev: 10, samples: 40 }), null);
  assert.ok(see.n > 0 && see.n <= 41, see.n);
  const far = counting(above10);
  assert.equal(viewingWindow(home, plane(30000), far, { minElev: 10 }), null);
  assert.equal(far.n, 0);
  assert.equal(viewingWindow(home, { ...plane(), gs: 0 }, far), null, 'no speed, no track to sample');
});

test('sampling starts at `from`', () => {
  const w = viewingWindow(home, plane(), above10, { minElev: 10, from: 50 });
  assert.ok(w.start >= 50, w.start);
});

test('the first clear view may be more than half a minute after closest approach', () => {
  const see = (az, el) => el >= 10 && az < 25;
  const w = viewingWindow(home, plane(2000), see, { minElev: 10, from: 135 });
  assert.ok(w.best > 140);
  assert.ok(keepPass({ t: -35 }, { best: w.best - 135 }, see));
  assert.equal(keepPass({ t: -60 }, { best: 0 }, see), false);
});

test('a late opening stays listed while visible without retaining ordinary receding planes', () => {
  const c = { t: -60, bearing: 90, elevation: 56, dist: 2000 };
  const window = { start: 0, best: 0, end: 42 };
  const obstructed = (az, el) => el >= 10 && az < 25;
  assert.equal(keepPass(c, window, obstructed), true);
  assert.equal(keepPass(c, window, above10), false);
  assert.equal(keepPass(c, { ...window, end: 0 }, obstructed), false);
  assert.equal(keepPass(c, null, obstructed), false);
});
