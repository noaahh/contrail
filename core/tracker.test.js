import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createTracker, reckon, STALE_MS, toFix } from './tracker.js';
import { flatHorizon } from './horizon.js';

const HOME = { lat: 47.3779, lon: 8.5403, alt: 400, eyeHeightM: 2 };
const T0 = 1_800_000_000_000, M_LAT = Math.PI / 180 * 6371000, FT = 0.3048;
const OPTS = { minElev: 10, sunAlt: 20 };
// Flying north at 200 m/s, `y` metres north and `x` east of home, about 9 km up.
const plane = (y, more = {}) => ({
  hex: 'abc123', flight: 'SWR8 ', t: 'BCS3', r: 'HB-JCA', src: 'test',
  lat: HOME.lat + y / M_LAT, lon: HOME.lon + (more.x ?? 1000) / (M_LAT * Math.cos(HOME.lat * Math.PI / 180)),
  alt_baro: 30000, alt_geom: 30000, gs: 200 / 0.514444, track: 0, baro_rate: 0, pos_at: T0, ...more,
});
const snap = (...ac) => ({ ac, sources: [{ id: 'test', own: true }] });
const ROUTE = { airline: 'Swiss', origin: { code: 'ZRH', city: 'Zurich', lat: 47.46, lon: 8.55 }, destination: { code: 'JFK', city: 'New York', lat: 40.64, lon: -73.78 } };
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);

test('toFix: units, the geoid under a barometric height, and what is not a position', () => {
  const geoid = { undulation: () => 48 };
  const f = toFix(plane(0, { gs: 100, geom_rate: 1000 }), geoid);
  near(f.alt, 30000 * FT, 1e-9); near(f.gs, 51.4444, 1e-4); near(f.vs, 5.08, 1e-9);
  near(toFix(plane(0, { alt_geom: undefined }), geoid).alt, 30000 * FT + 48, 1e-9);
  assert.equal(toFix(plane(0, { alt_baro: 'ground' })), null);
  assert.equal(toFix(plane(0, { alt_geom: undefined, alt_baro: undefined })), null);
  const lost = toFix(plane(0, { gs: undefined }));
  assert.deepEqual([lost.known, lost.gs], [false, 0]);
});

test('between fixes a plane flies on straight, for a minute at most', () => {
  const f = toFix(plane(0));
  near((reckon(f, T0 + 10000).lat - f.lat) * M_LAT, 2000, 0.01);
  near((reckon(f, T0 + 600000).lat - f.lat) * M_LAT, 12000, 0.01);
});

test('a new fix off the prediction blends in over two seconds, a big jump snaps, and live reuses its objects', () => {
  const tr = createTracker({ location: HOME });
  tr.update(snap(plane(-20000)), T0);
  const p = tr.planes.get('abc123'), t = T0 + 10000, predicted = tr.live(p, t).now.lat, { now, enu } = p;
  tr.update(snap(plane(-17500, { pos_at: t })), t); // 500 m further on than predicted
  near(p.now.lat, predicted, 1e-12, 'still at the prediction');
  near((tr.live(p, t + 1000).now.lat - predicted) * M_LAT, 200 + 250, 0.5, 'half way there');
  near((tr.live(p, t + 2000).now.lat - predicted) * M_LAT, 400 + 500, 0.5, 'there');
  assert.ok(p.now === now && p.enu === enu);
  tr.update(snap(plane(0, { pos_at: t + 3000 })), t + 3000);
  near(p.now.lat, HOME.lat, 1e-12, 'snapped');
});

test('planes that leave the snapshot or go quiet are removed, with a call before they go', () => {
  const gone = [];
  const tr = createTracker({ location: HOME, onRemove: (hex) => gone.push([hex, tr.planes.has(hex)]) });
  tr.update(snap(plane(0), plane(5000, { hex: 'def456' })), T0);
  tr.update(snap(plane(0)), T0);
  assert.deepEqual(gone, [['def456', true]]);
  tr.look(T0 + STALE_MS, OPTS);
  assert.equal(tr.planes.size, 1);
  tr.look(T0 + STALE_MS + 1, OPTS);
  assert.equal(tr.planes.size, 0);
});

test('names follow the route and the details when they arrive', () => {
  const tr = createTracker({ location: HOME });
  tr.update(snap(plane(0, { flight: 'XYZ', t: undefined, r: undefined })), T0);
  const p = tr.planes.get('abc123');
  assert.equal(p.name, 'XYZ');
  tr.setMeta(p, { status: 'ok', aircraft: { manufacturer: 'Airbus', type: 'A220-300', icaoType: 'BCS3', registration: 'HB-JCA' } });
  assert.equal(p.name, 'Airbus A220');
  tr.update(snap(plane(0, { route: ROUTE })), T0);
  assert.deepEqual([p.name, p.dest], ['Swiss A220', 'New York']);
});

test('a pass: its row, its window, and both in seconds from now', () => {
  const tr = createTracker({ location: HOME });
  tr.update(snap(plane(-40000, { route: ROUTE })), T0);
  const { passes, all } = tr.look(T0, OPTS), [r] = passes;
  assert.equal(all.length, 1);
  assert.deepEqual([r.hex, r.name, r.callsign, r.leg, r.originCity, r.turning, r.approx], ['abc123', 'Swiss A220', 'SWR8', 'ZRH → JFK', 'Zurich', false, false]);
  near(r.t, 200, 1); near(r.dist, 1000, 5); near(r.bearing, 90, 0.5); near(r.from, 180, 2);
  assert.ok(r.window.start < r.window.best && r.window.best < r.window.end);
  near(r.window.best, 200, 3);
  assert.ok(r.window.startElevation < 15 && r.window.startElevation < r.window.elevation && r.window.startBearing > 150, 'where it opens, not where it is best');
  const later = tr.look(T0 + 30000, OPTS).passes[0];
  assert.equal(later.window.best, r.window.best - 30);
  assert.equal(tr.look(T0, { ...OPTS, minElev: 60 }).passes[0].window.start > r.window.start, true, 'a higher minimum opens later');
});

test('hills and blocked sectors shorten the window, and hide a pass behind them for good', () => {
  const start = (tr) => { tr.update(snap(plane(-40000)), T0); return tr.look(T0, OPTS).passes[0]?.window?.start; };
  const open = start(createTracker({ location: HOME }));
  assert.ok(start(createTracker({ location: HOME, blocked: [[90, 270, 45]] })) > open);
  assert.equal(start(createTracker({ location: HOME, blocked: [[0, 360, 90]] })), undefined);
  const tr = createTracker({ location: HOME });
  assert.equal(start(tr), open);
  const hills = flatHorizon(2);
  hills.bands[0].angle.fill(40);
  tr.setHorizon(hills, 460);
  assert.equal(tr.home.alt, 462);
  assert.ok(tr.look(T0, OPTS).passes[0].window.start > open, 'worked out again for the new hills');
});

test('a turning plane has no window and is marked, a steady one again has', () => {
  const tr = createTracker({ location: HOME });
  tr.update(snap(plane(-40000, { track: 20 })), T0);
  tr.update(snap(plane(-38000, { pos_at: T0 + 10000 })), T0 + 10000);
  const [r] = tr.look(T0 + 10000, OPTS).passes;
  assert.deepEqual([r.turning, r.approx, r.window], [true, true, undefined]);
  tr.update(snap(plane(-36000, { pos_at: T0 + 20000 })), T0 + 20000);
  assert.equal(tr.look(T0 + 20000, OPTS).passes[0].turning, false);
  assert.ok(tr.look(T0 + 20000, OPTS).passes[0].window);
});

test('passes: the soonest best view first, at most twelve, none too far out or without a track', () => {
  const tr = createTracker({ location: HOME });
  const many = Array.from({ length: 15 }, (_, i) => plane(-20000 - 4000 * ((i * 7) % 15), { hex: `a${i}` }));
  tr.update(snap(...many, plane(-30000, { hex: 'wide', x: 9000 }), plane(-30000, { hex: 'dumb', track: undefined })), T0);
  const { passes, all } = tr.look(T0, OPTS), best = passes.map((p) => p.window.best);
  assert.equal(all.length, 17);
  assert.equal(passes.length, 12);
  assert.deepEqual(best, [...best].sort((a, b) => a - b));
  assert.ok(!passes.some((p) => p.hex === 'wide' || p.hex === 'dumb'));
});

test('snapshot: one plane for its card, from your own receiver, with its route and closest point', () => {
  const tr = createTracker({ location: HOME, blocked: [[170, 190, 30]] });
  tr.update(snap(plane(-40000, { route: ROUTE, squawk: '1000' })), T0);
  const s = tr.snapshot('abc123');
  assert.deepEqual([s.name, s.own, s.level, s.altFt, s.squawk, s.approaching, s.metaStatus], ['Swiss A220', true, 'FL300', 30000, '1000', true, 'pending']);
  assert.deepEqual(s.route.origin, { code: 'ZRH', city: 'Zurich' });
  assert.equal(s.now.hidden, 'blocked');
  near(s.closest.t, 200, 1);
  assert.equal(tr.snapshot('nope'), null);
});

test('a plane that does not fly the way its callsign says', () => {
  const tr = createTracker({ location: HOME }), wrong = { ...ROUTE, origin: { code: 'LIS', city: 'Lisbon', lat: 38.774, lon: -9.134 }, destination: { code: 'GVA', city: 'Geneva', lat: 46.238, lon: 6.109 } };
  tr.update(snap(plane(0, { route: ROUTE, track: 300 })), T0);
  assert.equal(tr.snapshot('abc123').route.fit, 'ok');
  assert.equal(tr.snapshot('abc123').vsKnown, true);
  tr.update(snap(plane(200, { route: wrong, track: 60, pos_at: T0 + 1000, baro_rate: undefined })), T0 + 1000);
  tr.update(snap(plane(400, { route: wrong, track: 60, pos_at: T0 + 2000, baro_rate: undefined })), T0 + 2000);
  assert.ok(['position', 'away'].includes(tr.snapshot('abc123').route.fit));
  assert.equal(tr.snapshot('abc123').vsKnown, false);
  tr.update(snap(plane(600, { route: 'error', pos_at: T0 + 3000 })), T0 + 3000);
  assert.equal(tr.snapshot('abc123').route, 'error');
});

test('the way ahead of any plane: when it is well in sight, also when it passes too far out for a row', () => {
  const tr = createTracker({ location: HOME });
  tr.setHorizon(flatHorizon(2), 400);
  tr.update(snap(plane(-60000, { x: 20000 })), T0);
  assert.equal(tr.look(T0, OPTS).passes.length, 0);
  const a = tr.ahead('abc123', T0, OPTS.minElev);
  assert.ok(a.window.start > 30 && a.window.end > a.window.start);
  assert.ok(a.way.at(-1).t >= a.window.end);
  for (const p of a.way) assert.ok(p.el >= 9 || p.t < a.window.start + 6 || p.t > a.window.end - 6);
  assert.equal(tr.ahead('nope', T0, OPTS.minElev), null);
  tr.update(snap(plane(-60000, { gs: undefined, pos_at: T0 + 1000 })), T0 + 1000);
  assert.equal(tr.ahead('abc123', T0 + 1000, OPTS.minElev), null);
});
