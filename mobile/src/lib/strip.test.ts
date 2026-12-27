import { expect, test } from 'bun:test';
import { contrast } from '@core/theme.js';
import { BASE_Y, groupsOf, LANE, LIGHTS, MARK_Y, nearest, RING, roughly, SPAN_MS, spanOf, sunsetAt, ticksOf, xOf } from './strip';

const T = Date.UTC(2026, 5, 18, 19, 26), MIN = 60000, W = 393;
const mark = (id: string, min: number, o = {}) => ({ id, at: T + min * MIN, ...o });

test('now at the left, 20 minutes at the right, nothing outside', () => {
  expect([xOf(T, T, W), xOf(T + 10 * MIN, T, W), xOf(T + SPAN_MS, T, W), xOf(T - MIN, T, W), xOf(T + 30 * MIN, T, W)]).toEqual([38, 196.5, 355, 38, 355]);
  expect([xOf(T, T, 320), xOf(T + SPAN_MS, T, 320)]).toEqual([30, 290]);
  expect([ticksOf(393, 1).length, ticksOf(320, 1), ticksOf(393, 1.35), ticksOf(393, 2)]).toEqual([5, [0, 2, 4], [0, 2, 4], [0, 4]]);
});
test('a time is exact for five minutes, then good to the minute', () => {
  expect(roughly(T + 5 * MIN, T)).toEqual({ at: T + 5 * MIN, rough: false, minutes: 5 });
  expect(roughly(T + 5 * MIN + 1000, T)).toEqual({ at: T + 5 * MIN, rough: true, minutes: 5 });
  expect(roughly(T + 7.6 * MIN, T)).toEqual({ at: T + 8 * MIN, rough: true, minutes: 8 });
});
test('sunset is never on a plane, also in the same minute', () => {
  const [g] = groupsOf([mark('a', 3)], T, W), s = sunsetAt(T + 3 * MIN, T, W, 1)!;
  expect(s.x).toBe(g.x);
  expect(LANE).toBeLessThan(MARK_Y - RING); expect(MARK_Y + RING).toBeLessThan(BASE_Y);
  expect(s.words).toBe('right');
  expect(sunsetAt(T + 18 * MIN, T, W, 1)!.words).toBe('left');
  expect([sunsetAt(T + 10 * MIN, T, 320, 1)!.words, sunsetAt(T + 10 * MIN, T, W, 1.7)!.words, sunsetAt(T + 3 * MIN, T, W, 1.94)!.words]).toEqual(['right', 'right', null]);
  expect([sunsetAt(T - 1, T, W, 1), sunsetAt(T + 21 * MIN, T, W, 1), sunsetAt(null, T, W, 1)]).toEqual([null, null, null]);
});
test('close marks share a circle that a finger can hit', () => {
  const of = (...m: ReturnType<typeof mark>[]) => groupsOf(m, T, W).map((g) => [g.ids.join(''), Math.round(g.x), g.rough]);
  expect(of(mark('c', 13), mark('a', 3), mark('b', 8, { rough: true }))).toEqual([['a', 86, false], ['b', 165, true], ['c', 244, false]]);
  // Three within a minute, in the order they come.
  expect(of(mark('b', 4.4), mark('a', 4), mark('c', 5, { rough: true }), mark('d', 13))).toEqual([['abc', 109, true], ['d', 244, false]]);
  // Whatever is there already keeps the circle at Now.
  expect(of(mark('a', 0, { live: true }), mark('b', 2))).toEqual([['ab', 38, false]]);
  // Joining moves the middle: the one before may then be too close as well.
  for (let n = 0; n < 200; n++) {
    const marks = Array.from({ length: 9 }, (_, i) => mark(`${i}`, (Math.sin(n * 7 + i * 13) + 1) * 10, { live: i === 0 && n % 2 === 0 })), all = groupsOf(marks, T, W);
    expect(all.flatMap((g) => g.ids).length).toBe(9);
    for (let i = 1; i < all.length; i++) expect(all[i].x - all[i - 1].x).toBeGreaterThanOrEqual(44);
  }
});
test('a finger along the strip is on the nearest one', () => {
  expect([nearest([38, 86, 244], 60), nearest([38, 86, 244], 70), nearest([38, 86, 244], 390), nearest([], 50)]).toEqual([0, 1, 2, -1]);
  expect([nearest([38, 86], 100, 22), nearest([38, 86], 130, 22)]).toEqual([1, -1]);
});
test('history ends now, five minutes after the one chosen, or with its day', () => {
  const day = { from: T - 3600000, to: T };
  expect(spanOf(T, day)).toEqual({ start: T - SPAN_MS, end: T, ...day });
  expect(spanOf(T + 5 * MIN, day).end).toBe(T);
  const early = spanOf(day.from + 2 * MIN, day);
  expect(early.start).toBeLessThan(day.from); // blank before midnight
});
test('white words read well in the light’s lane at every hour', () => {
  for (const [phase, [top, mid]] of Object.entries(LIGHTS)) {
    const k = (LANE - 6) / BASE_Y / 0.64, h = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), c = `#${h(top).map((v, i) => Math.round(v + (h(mid)[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
    expect(contrast('#ffffff', c), phase).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffc46b', c), phase).toBeGreaterThanOrEqual(phase === 'day' ? 3 : 4.5);
  }
});
