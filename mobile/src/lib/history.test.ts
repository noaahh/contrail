import { expect, test } from 'bun:test';
import { furthest, inSpan, midnight, nameOfDay, rowsOf, slice, titleOfDay, zone } from './history';

const Z = zone('Pacific/Auckland'), at = (s: string) => Date.parse(s);
test('days are home’s days, also when its clock changes', () => {
  const now = at('2026-06-20T13:30:00Z'); // 01:30 on the 21st there
  expect(Z.hhmm(now)).toBe('01:30');
  expect(slice(Z, now, 0)).toEqual({ since: at('2026-06-20T12:00:00Z'), until: undefined });
  expect(slice(Z, now, 1)).toEqual({ since: at('2026-06-19T12:00:00Z'), until: at('2026-06-20T12:00:00Z') });
  expect([nameOfDay(Z, now, 0), nameOfDay(Z, now, 1), nameOfDay(Z, now, 2)]).toEqual(['Today', 'Yesterday', 'Friday, 19 June']);
  expect([titleOfDay(Z, now, 0), titleOfDay(Z, now, 1), titleOfDay(Z, now, 2)]).toEqual(['Today, 21 June', 'Yesterday, 20 June', 'Friday, 19 June']);
  const spring = zone('Europe/Zurich'), day = at('2026-03-30T10:00:00Z');
  expect(midnight(spring, day, 1)).toBe(at('2026-03-28T23:00:00Z'));
  expect(midnight(spring, day, 0) - midnight(spring, day, 1)).toBe(23 * 3600000);
  expect([furthest(spring, day, day - 3 * 86400000), furthest(spring, day, day - 90 * 86400000), furthest(spring, day, null)]).toEqual([3, 30, 1]);
  expect(zone('Not/There').hhmm(day)).toBe(zone(null).hhmm(day));
});
test('one sighting marks one pass, not every one of that aircraft', () => {
  const T = at('2026-06-20T10:00:00Z'), pass = (t: number, o = {}) => ({ hex: 'aa', at: t, firstAt: t, lastAt: t, callsign: 'IBE631', type: 'A319', airline: 'Iberia', registration: 'EC-LRG', originCity: 'Madrid', destinationCity: 'Zurich', dist: 4200, elev: 40, maxElev: 51.2, bearing: 225, ...o });
  const rows = rowsOf([pass(T), pass(T - 5 * 3600000, { maxElev: null, originCity: null, destinationCity: null })], [{ id: 's1', hex: 'aa', at: T + 60000, callsign: 'IBE631' } as any], zone('UTC'));
  expect(rows.map((r) => [r.name, r.time, r.route, r.angle, r.sighting])).toEqual([['Iberia A319', '10:00', 'Madrid to Zurich', '51° up at its highest', 's1'], ['Iberia A319', '05:00', 'IBE631', 'At closest approach · 40° up', null]]);
  expect(rows.map((r) => r.up)).toEqual(['51° up', '40° up']);
  expect([inSpan(rows, T - 20 * 60000, T).length, inSpan(rows, T + 1, T + 9).length]).toEqual([1, 0]);
  expect(rows[0].detail).toBe('EC-LRG · IBE631 · A319 · South west · 4.2 km at its closest');
});
