import { expect, test } from 'bun:test';
import type { Sighting } from './logbook';
import { counts, dayName, sessionsOf } from './sessions';

const HOME = { lat: 46.5, lon: 7.5 }, at = (h: number, m: number, day = 20) => new Date(2026, 5, day, h, m).getTime();
const seen = (id: string, t: number, o: Partial<Sighting> = {}): Sighting => ({ id, hex: `a0000${id}`, at: t, callsign: 'SWR962', registration: 'HB-JCA', type: 'BCS3', aircraft: null, airline: 'Swiss', origin: 'GVA', destination: 'BER', originCity: 'Geneva', destinationCity: 'Berlin', leg: 'GVA → BER', ...o });

test('sessions: newest first, a gap of 45 minutes, places in words', () => {
  const log = [seen('3', at(14, 49), { place: { kind: 'home' } }), seen('2', at(14, 21), { place: { kind: 'away', lat: 46.515, lon: 7.522 } }), seen('1', at(14, 8)), seen('0', at(9, 0, 19), { originCity: null, destinationCity: null, leg: null })];
  const s = sessionsOf(log, new Set(['2']), HOME, at(20, 38));
  expect(s.map((x) => [x.title, x.where, x.data.map((r) => r.id)])).toEqual([
    ['Today · 14:08 to 14:49', 'Multiple places · some unknown', ['3', '2', '1']], ['Yesterday · 09:00', 'Place unknown', ['0']]]);
  expect(s[0].data.map((r) => r.where)).toEqual(['Home', 'About 2.4 km north east of home', 'Place unknown']);
  expect(s[0].data[1]).toMatchObject({ name: 'Swiss A220', line: 'Geneva to Berlin · HB-JCA', waiting: true, time: '14:21' });
  expect(s[1].data[0].line).toBe('HB-JCA');
});
test('days by name, with the year only when it is another', () => {
  expect(dayName(at(1, 0, 3), at(12, 0))).toBe('Wednesday, 3 June');
  expect(dayName(new Date(2025, 0, 2, 9).getTime(), at(12, 0))).toBe('Thursday, 2 January 2025');
});
test('counts', () => {
  expect(counts([seen('1', 1), seen('2', 2), seen('3', 3, { type: null })])).toEqual({ line: '3 sightings · 1 type', most: 'Most seen: Airbus A220 × 2' });
  expect(counts([seen('1', 1, { type: null })])).toEqual({ line: '1 sighting', most: null });
});
