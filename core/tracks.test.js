import { expect, test } from 'bun:test';
import { addPoint, bandOf, COARSE, compact, createTrack, FINE, GAP_MS, pack, paceOf, trackLines, unpack, unpackText } from './tracks.js';

const T0 = 1_800_000_000_000, M = Math.PI / 180 * 6371000, HOME = { lat: 47.3779, lon: 8.5403 };
// x, y in m from home.
const at = (s, x, y, alt = 10000, more = {}) => ({ t: T0 + s * 1000, lat: HOME.lat + y / M, lon: HOME.lon + x / (M * Math.cos(HOME.lat * Math.PI / 180)), alt, ...more });
const make = (points, tolerance) => { const t = createTrack(); for (const p of points) addPoint(t, p, tolerance); return t.points; };
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
// Where a track says the plane was at time t.
function whereAt(points, t) {
  const i = Math.max(1, points.findIndex((p) => p.t >= t)), a = points[i - 1], b = points[i], k = (t - a.t) / (b.t - a.t);
  return { y: (a.lat + (b.lat - a.lat) * k - HOME.lat) * M, x: (a.lon + (b.lon - a.lon) * k - HOME.lon) * M * Math.cos(HOME.lat * Math.PI / 180), alt: a.alt + (b.alt - a.alt) * k };
}
// A holding pattern while climbing: 200 m/s, turns of 3 km radius.
const hold = range(600, (s) => { const a = s * 200 / 3000; return at(s, 3000 * Math.cos(a) + s * 5, 3000 * Math.sin(a), 5000 + s * 20); });

test('straight and even flight needs two points, whatever the time of a report is off by', () => {
  expect(make(range(200, (s) => at(s, s * 230, s * 40))).length).toBe(2);
  expect(make(range(200, (s) => ({ ...at(s, s * 230, 0), t: T0 + s * 1000 + (s % 3) * 200 }))).length).toBeLessThan(8);
});

test('a plane that turns and climbs is never further off than allowed', () => {
  for (const [tolerance, most] of [[FINE, 300], [COARSE, 140]]) {
    const track = make(hold, tolerance);
    expect(track.length).toBeLessThan(most);
    for (const [s, p] of hold.entries()) {
      const w = whereAt(track, p.t), x = 3000 * Math.cos(s * 200 / 3000) + s * 5, y = 3000 * Math.sin(s * 200 / 3000);
      expect(Math.hypot(w.x - x, w.y - y)).toBeLessThan(Math.hypot(tolerance.across, tolerance.along) + 1);
      expect(Math.abs(w.alt - p.alt)).toBeLessThanOrEqual(tolerance.alt + 1);
    }
  }
});

test('a change of speed on a straight line is kept', () => {
  const p = make(range(200, (s) => at(s, s < 100 ? s * 230 : 23000 + (s - 100) * 120, 0)));
  expect(p.length).toBeGreaterThan(2);
  expect(whereAt(p, T0 + 100000).x).toBeCloseTo(23000, -3);
});

test('silence leaves a gap, and compacting keeps it', () => {
  const p = make([...range(30, (s) => at(s, s * 200, 0)), ...range(30, (s) => at(s + 30 + GAP_MS / 1000, 40000 + s * 200, 0))]);
  expect(p.map((x) => x.gap)).toEqual([false, false, true, false]);
  expect(compact(p).map((x) => x.gap)).toEqual([false, false, true, false]);
});

test('one bad position is left out, a real jump begins again', () => {
  const line = range(20, (s) => at(s, s * 200, 0)), bad = [...line]; bad[10] = at(10, 300000, 0);
  expect(make(bad)).toEqual(make(line.filter((_, i) => i !== 10)));
  const p = make([...line, at(20, 300000, 0), at(21, 300200, 0), at(22, 300400, 0)]);
  expect(p.filter((x) => x.gap).length).toBe(1);
  expect(p.at(-1).t).toBe(T0 + 22000);
  expect(addPoint({ points: [at(5, 0, 0)], middle: [], odd: null }, at(5, 0, 0))).toBe(false);
});

test('packed and back: to a metre, a tenth of a second and 25 ft, in about 8 bytes a point', () => {
  const points = [...make(hold), at(2000, -90000, -200000, null, { gap: true }), at(2010, -90100, -200000, null, { gap: false }), at(2020, -90100, -200000, -100, { gap: false })];
  const bytes = pack(points), back = unpack(bytes);
  expect(back.length).toBe(points.length);
  expect(bytes.length / points.length).toBeLessThan(10);
  for (const [i, p] of points.entries()) {
    expect(Math.abs(back[i].t - p.t)).toBeLessThanOrEqual(50);
    expect(Math.abs(back[i].lat - p.lat)).toBeLessThan(6e-6);
    expect(Math.abs(back[i].lon - p.lon)).toBeLessThan(6e-6);
    expect(back[i].gap).toBe(p.gap);
    if (p.alt == null) expect(back[i].alt).toBe(null); else expect(Math.abs(back[i].alt - p.alt)).toBeLessThanOrEqual(12.5);
  }
  expect(unpackText(btoa(String.fromCharCode(...bytes)))).toEqual(back);
  expect(unpack(new Uint8Array())).toEqual([]);
});

test('height bands', () => { expect([null, 0, 4000, 6000, 20000, 38000].map(bandOf)).toEqual([3, 0, 0, 1, 2, 3]); });

test('a track in words, with the day when it is not today', () => {
  const now = new Date(2026, 11, 28, 15, 0).getTime(), from = new Date(2026, 11, 28, 14, 2).getTime(), track = { hex: '4b1805', callsign: 'SWR8', type: 'BCS3', from, to: from + 29 * 60000 };
  expect(trackLines(track, null, now)).toEqual(['SWR8, A220', '14:02 to 14:31']);
  expect(trackLines(track, { t: from + 600000, alt: 11319 }, now)[1]).toBe('14:12 at 3,450 m');
  expect(trackLines({ ...track, callsign: null, type: null }, { t: from - 86400000, alt: null }, now)).toEqual(['4B1805', '27 Dec, 14:02']);
});

test('what a year adds, once there is a day to go by', () => {
  const ages = [{ bytes: 700 }], now = T0, day = 86400000;
  expect(paceOf({ now, oldest: now - 100 * day, ages })).toBe(36500);
  expect(paceOf({ now, oldest: now - 2 * day, ages })).toBe(127750);
  expect(paceOf({ now, oldest: now - 3600000, ages })).toBe(null);
});
