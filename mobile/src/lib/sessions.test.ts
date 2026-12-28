import { expect, test } from 'bun:test';
import type { Sighting } from './logbook';
import { counts, dayName, only, sessionsOf } from './sessions';

const HOME = { lat: 46.5, lon: 7.5 }, at = (h: number, m: number, day = 20) => new Date(2026, 5, day, h, m).getTime();
const seen = (id: string, t: number, o: Partial<Sighting> = {}): Sighting => ({ id, hex: `a0000${id}`, at: t, callsign: 'SWR962', registration: 'HB-JCA', type: 'BCS3', aircraft: null, airline: 'Swiss', origin: 'GVA', destination: 'BER', originCity: 'Geneva', destinationCity: 'Berlin', leg: 'GVA → BER', ...o });

test('sessions: newest first, a gap of 45 minutes', () => {
  const log = [seen('3', at(14, 49), { place: { kind: 'home' } }), seen('2', at(14, 21), { place: { kind: 'away', lat: 46.515, lon: 7.522 } }), seen('1', at(14, 8)), seen('0', at(9, 0, 19), { origin: null, destination: null, originCity: null, destinationCity: null, leg: null })];
  const s = sessionsOf(log, new Set(['2']), HOME, at(20, 38));
  expect(s.map((x) => [x.day, x.when, x.data.map((r) => r.id)])).toEqual([['Today', '14:08 to 14:49', ['3', '2', '1']], ['Yesterday', '09:00', ['0']]]);
  expect(s[0].data[1]).toMatchObject({ name: 'Swiss A220', from: { code: 'GVA', city: 'Geneva' }, to: { code: 'BER', city: 'Berlin' }, big: null, detail: 'HB-JCA · SWR962 · About 2.4 km north east of home', waiting: true, time: '14:21' });
  expect([s[0].data[0].detail, s[0].data[2].detail]).toEqual(['HB-JCA · SWR962 · Home', 'HB-JCA · SWR962']);
  expect(s[1].data[0]).toMatchObject({ from: null, to: null, big: 'HB-JCA', detail: 'SWR962' });
  expect(sessionsOf([seen('1', at(9, 0), { origin: null, originCity: null })], new Set(), HOME, at(20, 0))[0].data[0]).toMatchObject({ from: null, big: 'To Berlin' });
  expect(sessionsOf([seen('1', at(9, 0), { callsign: 'HBKXA', registration: 'HB-KXA', origin: null, destination: null, originCity: null, destinationCity: null })], new Set(), HOME, at(20, 0))[0].data[0]).toMatchObject({ big: 'HB-KXA', detail: '' });
});
test('days by name, with the year only when it is another', () => {
  expect(dayName(at(1, 0, 3), at(12, 0))).toBe('Wednesday, 3 June');
  expect(dayName(new Date(2025, 0, 2, 9).getTime(), at(12, 0))).toBe('Thursday, 2 January 2025');
});
test('sessions: the light of its hour, firsts after the first evening, one type alone', () => {
  const s = sessionsOf([seen('3', at(23, 30), { type: 'A388' }), seen('2', at(23, 20)), seen('1', at(12, 0, 19))], new Set(), HOME, at(23, 40));
  expect(s.map((x) => x.data.map((r) => [r.phase, r.first]))).toEqual([[['night', 'Airbus A380'], ['night', null]], [['day', null]]]);
  expect(only(s, 'Airbus A380').map((x) => x.data.map((r) => r.id))).toEqual([['3']]);
  expect(only(s, null)).toBe(s);
});
test('counts', () => {
  expect(counts([seen('1', 1), seen('2', 2), seen('3', 3, { type: 'A388', callsign: 'UAE88' }), seen('4', 4, { type: null })])).toEqual({ figures: [[4, 'sightings'], [2, 'types'], [2, 'airlines']], types: [{ family: 'Airbus A220', n: 2 }, { family: 'Airbus A380', n: 1 }] });
  expect(counts([seen('1', 1, { type: null })])).toEqual({ figures: [[1, 'sighting'], [0, 'types'], [1, 'airline']], types: [] });
});
