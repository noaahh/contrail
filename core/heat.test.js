import { expect, test } from 'bun:test';
import { addFlight, addTo, farthest, FLOWN, flownHeat, flownLines, HEARD, heardHeat, heardLines, liftFor, packCells, squareAt, squareOf, unpackCells } from './heat.js';
import { metresPerPx, TILE } from './mercator.js';

const HOME = { lat: 47.3779, lon: 8.5403 }, at = (lat, lon, alt = 3000, gap = false) => ({ t: 0, lat, lon, alt, gap });
const flown = (...flights) => { const cells = new Map(); for (const f of flights) addFlight(cells, f); return cells; };

test('a flight counts once in every square on its way, also between its points', () => {
  const cells = flown([at(47.3, 8.5), at(47.3, 8.8)]);
  const xs = [...cells.keys()].map((k) => squareOf(k, FLOWN.level).x).sort((a, b) => a - b);
  expect(xs.length).toBeGreaterThan(12);
  expect(xs.at(-1) - xs[0]).toBe(xs.length - 1); // none left out
  expect([...cells.values()].every((c) => c.reduce((a, b) => a + b) === 1)).toBe(true);
  const back = flown([at(47.3, 8.5), at(47.3, 8.8), at(47.3, 8.5)]);
  expect([...back.values()]).toEqual([...cells.values()]);
});

test('nothing is counted where nothing is known, and a square takes the lowest height', () => {
  expect(flown([at(47.3, 8.5), at(47.3, 8.8, 3000, true)]).size).toBe(2);
  expect([...flown([at(47.3, 8.5, 30000), at(47.3, 8.5, 3000)]).values()]).toEqual([[1, 0, 0, 0]]);
  expect([...flown([at(47.3, 8.5, null)]).values()]).toEqual([[0, 0, 0, 1]]);
});

test('packed and back, small', () => {
  const cells = flown([at(47.3, 8.5), at(47.6, 8.9, 30000)], [at(47.3, 8.5), at(47.0, 8.1)]), bytes = packCells(cells);
  expect(new Map([...unpackCells(bytes, FLOWN.width)])).toEqual(new Map([...cells].sort((a, b) => a[0] - b[0])));
  expect(bytes.length).toBeLessThan(cells.size * 8);
  expect(unpackCells(packCells(new Map()), 3).size).toBe(0);
});

test('the map gets squares big enough to see, and far out a flight is still one', () => {
  for (const zoom of [6, 8, 9, 12]) expect(TILE * 2 ** (zoom - FLOWN.level + liftFor(FLOWN.level, zoom))).toBeGreaterThanOrEqual(12);
  expect(liftFor(FLOWN.level, 12)).toBe(0);
  const cells = flown([at(47.3, 8.5), at(47.3, 8.8)]);
  expect(flownHeat(cells, 2).size).toBeLessThan(cells.size / 2);
  expect([...flownHeat(cells, 2).values()].every((v) => v === 1)).toBe(true);
  expect(flownHeat(cells, 0, 3).size).toBe(0);
  expect(metresPerPx(47.4, 9) * TILE * 2 ** (9 - FLOWN.level)).toBeCloseTo(1656, -2);
});

test('a share borrows from around when a square has too few, and says nothing without anybody to compare with', () => {
  const key = squareAt(47.4, 8.5, HEARD.level), { x, y } = squareOf(key, HEARD.level), next = (dx) => y * 2 ** HEARD.level + (x ^ dx), cells = new Map();
  addTo(cells, key, [3, 4, 2]); addTo(cells, next(1), [6, 8, 6]);
  expect(heardHeat(cells).get(next(1))).toBe(6 / 8);
  expect(heardHeat(cells).get(key)).toBe(8 / 12);
  expect(heardHeat(new Map([[key, [2, 3, 2]]])).size).toBe(0);
  expect(heardHeat(new Map([[key, [20, 0, 0]]])).size).toBe(0);
  expect(heardHeat(new Map([[key, [20, 0, 0]]]), 0, 'heard').get(key)).toBe(1);
  expect(heardHeat(new Map([[key, [0, 10, 0]]])).get(key)).toBe(0);
});

test('the farthest needs to be heard more than once', () => {
  const cells = new Map([[squareAt(48.4, 8.54, HEARD.level), [2, 0, 0]], [squareAt(50, 8.54, HEARD.level), [1, 0, 0]]]), far = farthest(cells, HOME);
  expect(far.dist / 1000).toBeCloseTo(113, -1);
  expect(Math.min(far.bearing, 360 - far.bearing)).toBeLessThan(3);
  expect(farthest(new Map(), HOME)).toBe(null);
});

test('what a square says', () => {
  expect(flownLines([2, 0, 5, 0])).toEqual(['7 flights over here', '2 below 1500 m']);
  expect(flownLines([0, 0, 1, 0])).toEqual(['1 flight over here', 'all above 4000 m']);
  expect(flownLines([2, 0, 5, 0], 2)).toEqual(['5 flights over here', 'to 8000 m']);
  expect(flownLines([2, 0, 0, 0], 1)).toBe(null);
  expect(flownLines(undefined)).toBe(null);
  expect(heardLines([9, 10, 8])).toEqual(['80% heard', '8 of 10 times a plane was here']);
  expect(heardLines([1, 0, 0])[0]).toBe('Heard 1 time');
  expect(heardLines([9, 10, 8], 'heard')).toEqual(['Heard 9 times', 'another source had a plane here 10 times']);
  expect(heardLines([1, 2, 1])[0]).toBe('1 of 2 heard');
});
