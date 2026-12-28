import { expect, test } from 'bun:test';
import { dayName, dayOf, daysAgo, hhmm, midnight, mmss, shortDate } from './time.js';

const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const now = at(2026, 12, 8, 21, 4);
test('clock times and countdowns', () => {
  expect(hhmm(now)).toBe('21:04');
  expect(hhmm(at(2026, 1, 2, 7, 5))).toBe('07:05');
  expect(mmss(221.9)).toBe('3:41');
});
test('days are counted by the calendar, also across a clock change', () => {
  expect(midnight(now, 1)).toBe(at(2026, 12, 7));
  expect(midnight(now, -1)).toBe(at(2026, 12, 9));
  expect(daysAgo(at(2026, 12, 7, 23, 59), now)).toBe(1);
  expect(daysAgo(at(2026, 3, 28, 12), at(2026, 3, 30, 1))).toBe(2);
});
test('days in words, with the year only when it is another one', () => {
  expect(dayOf(at(2026, 3, 5))).toBe('2026-03-05');
  expect([dayName(now, now), dayName(at(2026, 12, 7), now), dayName(at(2026, 12, 1), now)]).toEqual(['Today', 'Yesterday', 'Tuesday, 1 December']);
  expect(dayName(at(2025, 12, 1), now)).toBe('Monday, 1 December 2025');
  expect([shortDate(at(2026, 12, 1), now), shortDate(at(2025, 12, 1), now)]).toEqual(['1 Dec', '1 Dec 2025']);
});
