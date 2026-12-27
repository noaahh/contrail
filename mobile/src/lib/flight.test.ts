import { expect, test } from 'bun:test';
import type { Plane } from '../passes/cue';
import { factsOf, type Visits } from './flight';

const T = new Date(2026, 5, 10, 20, 38).getTime();
const plane = (o: Partial<Plane> = {}) => ({
  hex: 'a', name: 'Iberia A319', callsign: 'IBE631', registration: 'EC-LRG', type: 'A319', aircraft: null, airline: 'Iberia', origin: 'MAD', destination: 'ZRH', originCity: 'Madrid', destinationCity: 'Zurich',
  now: { bearing: 224.6, elevation: 33.8, dist: 12340 }, fixAt: T - 3000, lostAt: null, level: 'FL360', gs: 439.6, vs: -1240, ...o,
}) as Plane;
const of = (p: Plane, o: { visits?: Visits; log?: any[]; loaded?: boolean; feed?: any; home?: boolean } = {}) => {
  const g = factsOf(p, { feed: o.feed ?? { state: 'live', at: T }, now: T, book: { log: o.log ?? [], loaded: o.loaded ?? true } as any, visits: o.visits ?? null, home: o.home ?? true });
  return { titles: g.map((x) => [x.title, x.note].filter(Boolean).join(' · ')), ...Object.fromEntries(g.flatMap((x) => x.facts)) } as Record<string, any>;
};
test('the facts of a flight, and only the ones that are known', () => {
  expect(of(plane())).toMatchObject({ From: 'Madrid (MAD)', To: 'Zurich (ZRH)', Callsign: 'IBE631', Speed: '440 kt', Climb: 'Descending 1,200 ft/min', Distance: '12.3 km', Direction: 'South west · 225°', titles: ['Flight', 'From home', 'Before'] });
  const bare = of(plane({ originCity: null, origin: null, callsign: null, gs: null, vs: 20 }));
  expect([bare.From, bare.Callsign, bare.Speed, bare.Climb]).toEqual([undefined, undefined, undefined, 'Level']);
});
test('what there is from before, and that old numbers are old', () => {
  expect(of(plane())).toMatchObject({ 'Your last sighting': 'No earlier sightings' });
  expect(of(plane())['Recorded visits over home']).toBeUndefined();
  const known = of(plane({ lostAt: T - 60000 }), { visits: { count: 3, last: T - 86400000 }, log: [{ hex: 'a', at: T - 3600000 }, { hex: 'b', at: T }], home: false });
  expect(known).toMatchObject({ 'Your last sighting': 'Today, 19:38', 'Recorded visits over home': '3 · last Yesterday, 20:38', titles: ['Flight', 'From where you stand · As of 20:37', 'Before'] });
  expect(of(plane(), { visits: 'failed', loaded: false })).toMatchObject({ 'Your last sighting': 'History unavailable', 'Recorded visits over home': 'History unavailable' });
});
