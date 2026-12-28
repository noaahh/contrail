import { expect, test } from 'bun:test';
import { samePass } from './alert.js';

const NOW = 1_800_000_000_000, MIN = 60000;
const PASS = { hex: '4b1805', callsign: 'SWR8', startAt: NOW + 4 * MIN, bestAt: NOW + 5 * MIN, endAt: NOW + 6 * MIN };
const plane = (more = {}) => ({ hex: '4b1805', callsign: 'SWR8', ...more });
test('the same pass by its best moment, by when it comes into view, or by the clock', () => {
  expect(samePass(PASS, plane({ window: { best: 300 } }), NOW)).toBe(true);
  expect(samePass(PASS, plane({ window: { best: 3600 } }), NOW)).toBe(false);
  expect(samePass(PASS, plane({ opening: { at: NOW + 4 * MIN } }), NOW)).toBe(true);
  expect(samePass(PASS, plane({ opening: { at: NOW + 60 * MIN } }), NOW)).toBe(false);
  expect(samePass(PASS, plane(), NOW)).toBe(true);
  expect(samePass(PASS, plane(), NOW - 20 * MIN)).toBe(false);
  expect(samePass(PASS, plane(), NOW + 60 * MIN)).toBe(false);
});
test('another aircraft or its next flight is another pass, a callsign not heard yet is not', () => {
  expect(samePass(PASS, plane({ hex: 'abcdef' }), NOW)).toBe(false);
  expect(samePass(PASS, plane({ callsign: 'SWR9' }), NOW)).toBe(false);
  expect(samePass(PASS, plane({ callsign: null }), NOW)).toBe(true);
  expect(samePass(PASS, null, NOW) || samePass(null, plane(), NOW)).toBe(false);
});
