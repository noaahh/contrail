import { expect, test } from 'bun:test';
import { catalogue, entryOf, split, typeKey } from './catalogue';
import type { Sighting } from './logbook';

const DAY = 86400000, NOW = 100 * DAY;
const seen = (id: string, o: Partial<Sighting> = {}): Sighting => ({ id, hex: `a${id}`, at: +id * 1000, callsign: 'SWR962', registration: 'HB-JCA', type: 'BCS3', aircraft: null, airline: 'Swiss', origin: 'GVA', destination: 'BER', originCity: 'Geneva', destinationCity: 'Berlin', leg: 'GVA → BER', ...o });

test('variants add up to one type, repeats of one aircraft count once', () => {
  const c = catalogue([seen('1', { type: 'A319' }), seen('2', { type: 'A20N', hex: 'x' }), seen('3', { type: 'A20N', hex: 'x' }), seen('4')], null, NOW);
  expect(c.types.map((t) => [t.over, t.name, t.n, t.planes, t.among, t.first, t.last])).toEqual([['Airbus', 'A320 family', 3, 2, ['A320neo', 'A319'], 1000, 3000], ['Airbus', 'A220', 1, 1, [], 4000, 4000]]);
});
test('a type without a name of its own is one type, however its model is spelled', () => {
  const c = catalogue([seen('1', { type: 'J328', aircraft: 'Dornier Do 328 Jet 310' }), seen('2', { type: 'J328', aircraft: 'Dornier 328-300' }), seen('3', { type: 'ZZZZ' }), seen('4', { type: null, aircraft: 'Zeppelin NT' }), seen('5', { type: null })], null, NOW);
  expect(c.types.map((t) => [t.over, t.name, t.n])).toEqual([['Dornier', '328-300', 2], ['Zeppelin', 'NT', 1], [null, 'ZZZZ', 1]]);
});
test('a variant is not the type itself again', () => {
  expect(catalogue([seen('1', { type: 'C172' })], null, NOW).types[0]).toMatchObject({ over: 'Cessna', name: '172', among: [] });
});
test('airlines by callsign first, airports from both ends', () => {
  const c = catalogue([seen('1'), seen('2', { airline: 'Swiss International Air Lines' }), seen('3', { callsign: 'HBKXA', airline: null, origin: null, originCity: null, destination: null, destinationCity: null }), seen('4', { callsign: 'EZY12', airline: 'easyJet UK', origin: 'BER', originCity: 'Berlin', destination: 'BER' })], null, NOW);
  expect(c.airlines.map((a) => [a.name, a.n])).toEqual([['Swiss', 2], ['easyJet', 1]]);
  expect(c.airports.map((a) => [a.name, a.over, a.n])).toEqual([['BER', 'Berlin', 3], ['GVA', 'Geneva', 2]]);
  expect(entryOf(c, { kind: 'airport', key: 'GVA' })?.n).toBe(2);
  expect(entryOf(c, { kind: 'type', key: 'gone' })).toBeNull();
});
test('still to spot: what passes over home, without what is in the logbook', () => {
  const stats = { totals: { passes: 60, since: NOW - 10 * DAY }, types: [{ type: 'BCS3', model: null, n: 9 }, { type: 'A319', model: null, n: 5 }, { type: 'A20N', model: null, n: 5 }, { type: 'A388', model: null, n: 1 }] };
  const c = catalogue([seen('1'), seen('2', { type: 'A388' })], stats, NOW);
  // By the family: an A321 that never came does not make the A320 family rare.
  expect(catalogue([seen('1', { type: 'A321' })], stats, NOW).types[0].rare).toBe(false);
  expect(c.missing).toEqual([{ key: 'Airbus A320 family', over: 'Airbus', name: 'A320 family', note: 'Passes most days' }]);
  expect(c.types.map((t) => t.rare)).toEqual([false, true]);
  expect(catalogue([], null, NOW)).toEqual({ types: [], airlines: [], airports: [], missing: [] });
});
test('maker and name', () => {
  expect(['McDonnell Douglas MD-11', 'ATR 42 and 72', 'Gulfstream', 'Airbus light helicopters'].map(split)).toEqual([{ over: 'McDonnell Douglas', name: 'MD-11' }, { over: 'ATR', name: '42 and 72' }, { over: null, name: 'Gulfstream' }, { over: 'Airbus', name: 'Light helicopters' }]);
  expect(typeKey('a319')).toBe('Airbus A320 family');
});
