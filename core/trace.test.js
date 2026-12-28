import { expect, test } from 'bun:test';
import { PAIR_MS } from './mode-s.js';
import { addFrames, fromHome, latestPosition, partnerOf, placeOf, rulers } from './trace.js';

// The example of mode-s.org: an even and an odd position of 40621D over the Netherlands, 38000 ft.
const EVEN = '8D40621D58C382D690C8AC2863A7', ODD = '8D40621D58C386435CC412692AD6', NAME = '8D4840D6202CC371C32CE0576098';
const T = 1_800_000_000_000, HOME = { lat: 52, lon: 4.5, eye: 50, sea: 43 };
const list = (...f) => addFrames([], f.map(([hex, s]) => ({ hex, t: T + s * 1000, level: -20 })));

test('messages get numbers of their own and the oldest go first', () => {
  const a = list([EVEN, 0], [ODD, 1], ['nonsense', 2]);
  expect(a.map((f) => [f.id, f.kind, f.icao])).toEqual([[1, 'position', '40621d'], [2, 'position', '40621d']]);
  expect(addFrames(a, [{ hex: NAME, t: T, level: null }], 2).map((f) => f.id)).toEqual([2, 3]);
});

test('an even and an odd message make a place, from anywhere on earth', () => {
  const l = list([ODD, 0], [NAME, 0.5], [EVEN, 1]), f = latestPosition(l), p = placeOf(l, f, null);
  expect(f.id).toBe(3);
  expect(partnerOf(l, f).id).toBe(1);
  expect(p.how).toBe('pair');
  expect([p.lat, p.lon]).toEqual([expect.closeTo(52.2572, 4), expect.closeTo(3.91937, 4)]);
});

test('one alone needs to know about where it was heard, and too old a partner is none', () => {
  const l = list([ODD, 0], [EVEN, PAIR_MS / 1000 + 1]), p = placeOf(l, l[1], HOME);
  expect(p).toMatchObject({ how: 'near', lat: expect.closeTo(52.2572, 4), lon: expect.closeTo(3.91937, 4), altFt: 38000 });
  expect(placeOf(l, l[1], null).how).toBe(null);
  expect(placeOf(list([NAME, 0]), list([NAME, 0])[0], HOME).how).toBe(null);
});

test('the two rulers have one mark in common', () => {
  const l = list([ODD, 0], [EVEN, 1]), r = rulers(placeOf(l, l[1], HOME));
  for (const { even, odd, at, from, to } of [r.lat, r.lon]) {
    const together = even.filter((a) => odd.some((b) => Math.abs(a - b) < 0.05));
    expect(together.length).toBe(1);
    expect(Math.abs(together[0] - at)).toBeLessThan(0.05);
    expect(even.every((v) => v >= from && v <= to)).toBe(true);
  }
  expect(r.lat.even.length).toBe(15);
});

test('from home: how far, which way, how high, and behind the hills or not', () => {
  const at = { lat: 52.2572, lon: 3.91937, altFt: 38000 }, up = fromHome(HOME, at, Array(360).fill(5)), low = fromHome(HOME, at, Array(360).fill(20));
  expect(up.dist / 1000).toBeCloseTo(48.9, 0);
  expect(up.bearing).toBeCloseTo(306, 0);
  expect(up.sight.el).toBeCloseTo(13, 0);
  expect([up.hidden, low.hidden, fromHome(HOME, at, null).hidden]).toEqual([false, true, null]);
  expect(fromHome(HOME, { ...at, altFt: null }, null).sight).toBe(null);
});
