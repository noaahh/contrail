import { expect, test } from 'bun:test';
import { countBy, overTime, pick, sortPasses, spanWords, toCsv, UNKNOWN } from './archive.js';
import { midnight, shortDate } from './time.js';

const T = new Date(2026, 5, 10, 9, 30).getTime(), HOUR = 3600000;
const pass = (o) => ({ at: T, hex: '4b1805', callsign: 'SWR8', registration: 'HB-JNA', type: 'A320', model: null, airline: null, origin: 'ZRH', destination: 'GVA', dist: 3000, elev: 40, maxElev: 44, bearing: 90, alt: 3000, src: 'x', own: false, ...o });
const passes = [pass(), pass({ at: T + HOUR, type: 'B77W', bearing: 180 }), pass({ at: T + 2 * HOUR, origin: null, maxElev: 80 }), pass({ type: null, callsign: 'EDW1' })];

test('counts by size with the unknown last, or in their own order with the empty ones', () => {
  expect(countBy(passes, 'type').map((r) => [r.group, r.n])).toEqual([['A320', 2], [expect.stringContaining('777'), 1], [UNKNOWN, 1]]);
  expect(countBy(passes, 'side').filter((r) => r.n).map((r) => r.group)).toEqual(['E', 'S']);
  expect(countBy(passes, 'side').length).toBe(8);
  expect(countBy(passes, 'route')).toEqual([{ group: 'ZRH to GVA', n: 3 }, { group: UNKNOWN, n: 1 }]);
});
test('filters go together, and one can be left out to see what else there is', () => {
  const only = { type: 'A320', side: 'E' };
  expect(pick(passes, { only }).length).toBe(2);
  expect(pick(passes, { only: { ...only, side: 'S' } }, 'side').length).toBe(2);
  expect(pick(passes, { span: { from: T, to: T + HOUR } }).length).toBe(2);
  expect(pick(passes, { span: { from: T, to: T + HOUR } }, 'span').length).toBe(4);
  expect(pick(passes, { only: { route: UNKNOWN } }).length).toBe(1);
  expect(pick(passes, { words: 'edw' }).length).toBe(1);
});
test('over time by the hour, or by the day, and nothing is lost', () => {
  const day = midnight(T), hours = overTime(passes, day, day + 12 * HOUR);
  expect(hours.length).toBe(12);
  expect(hours.filter((b) => b.n).map((b) => [new Date(b.from).getHours(), b.n])).toEqual([[9, 2], [10, 1], [11, 1]]);
  // Across the change to winter time.
  const from = new Date(2026, 9, 10).getTime(), days = overTime([pass({ at: new Date(2026, 9, 26, 0, 30).getTime() })], from, new Date(2026, 10, 1).getTime());
  expect(days.every((b) => new Date(b.from).getHours() === 0)).toBe(true);
  expect(shortDate(days.find((b) => b.n).from, T)).toBe('26 Oct');
});
test('sorting keeps the unknown at the end both ways', () => {
  for (const down of [false, true]) expect(sortPasses(passes, { key: 'type', down }).at(-1).type).toBe(null);
  expect(sortPasses(passes, { key: 'at', down: true })[0].at).toBe(T + 2 * HOUR);
});
test('CSV: quoted where needed, and no formulas from the radio', () => {
  const [head, row] = toCsv([pass({ model: 'A320, "neo"', callsign: '=1+1' })]).split('\r\n');
  expect(head.split(',').slice(0, 3)).toEqual(['time', 'hex', 'callsign']);
  expect(row).toContain('"A320, ""neo"""');
  expect(row).toContain(",'=1+1,");
});
test('a span in words', () => {
  const day = (t) => shortDate(t, T), m = midnight(T);
  expect(spanWords({ from: m, to: midnight(T, -1) }, day)).toBe('10 Jun');
  expect(spanWords({ from: m + 9 * HOUR, to: m + 11 * HOUR }, day)).toBe('10 Jun, 09:00 to 11:00');
  expect(spanWords({ from: m, to: midnight(T, -3) }, day)).toBe('10 Jun to 12 Jun');
});
