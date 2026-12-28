import { expect, test } from 'bun:test';
import type { Feed, Plane } from '../passes/cue';
import { routeLine } from '../passes/words';
import { aircraftOf, callsignOf, freshOf, historyOf, readingsOf, routeOf, skyOf, type Fresh } from './flight';

const T = new Date(2026, 5, 10, 20, 38, 30).getTime(), LIVE: Fresh = { state: 'live', word: 'Live' };
const plane = (o: Partial<Plane> = {}) => ({
  hex: 'a', name: 'Iberia A319', callsign: 'IBE631', registration: 'EC-LRG', type: 'A319', aircraft: null, airline: 'Iberia', manufacturer: 'Airbus', origin: 'MAD', destination: 'ZRH', originCity: 'Madrid', destinationCity: 'Zurich',
  now: { bearing: 104.4, elevation: 52.2, dist: 5240 }, hidden: null, fixAt: T - 3000, lostAt: null, level: 'FL146', gs: 366.6, vs: 2880, vsKnown: true, routeStatus: 'ok', progress: 0.4, fit: 'ok', ...o,
}) as Plane;

test('live, old, lost and offline, each with the time its numbers were true', () => {
  const of = (o: Partial<Plane>, feed: Feed = { state: 'live', at: T }) => freshOf(plane(o), feed, T);
  expect(of({})).toEqual(LIVE);
  expect(of({ fixAt: T - 20000, lostAt: T - 20000 })).toEqual({ state: 'old', word: 'As of 20:38' });
  expect(of({ fixAt: T - 60000, lostAt: T - 60000 })).toEqual({ state: 'lost', word: 'Lost track · 20:37' });
  expect(of({ fixAt: T - 20000 }, { state: 'delayed', at: T - 20000 })).toEqual({ state: 'old', word: 'As of 20:38' });
  expect(of({ fixAt: T - 90000, lostAt: T - 90000 }, { state: 'offline', at: T - 80000 })).toEqual({ state: 'offline', word: 'Offline · 20:37' });
  expect([of({}, { state: 'starting', slow: false }).state, of({ fixAt: T - 40000 }, { state: 'starting', slow: false }).state]).toEqual(['live', 'old']);
});

test('in your sky: seen, hidden, overhead, below the horizon, estimated', () => {
  const of = (o: Partial<Plane> = {}, more = {}) => skyOf(plane(o), LIVE, { from: 'home', sure: true, ...more });
  expect(of()).toEqual({ label: 'In your sky', title: 'East · high in the sky', from: 'Home', bearing: '104° bearing', angle: '52°', km: '5.2', ray: true, said: 'Live. From home, east, 104 degrees, 52 degrees up, 5.2 kilometres away.' });
  expect(of({ hidden: 'hill' })).toMatchObject({ title: 'East · behind the hills', ray: true });
  expect(of({ hidden: 'blocked' }).title).toBe('East · blocked from home');
  expect(of({ now: { bearing: 359.8, elevation: 74, dist: 9000 } })).toMatchObject({ title: 'Almost overhead', bearing: null, said: 'Live. From home, almost overhead, 74 degrees up, 9.0 kilometres away.' });
  expect(of({ now: { bearing: 359.8, elevation: -3.2, dist: 90000 } })).toMatchObject({ title: 'North · below the horizon', bearing: '0° bearing', angle: '−3°', ray: false, said: 'Live. From home, north, 0 degrees, below the horizon, 3 degrees down, 90.0 kilometres away.' });
  expect(of({}, { from: 'picked', sure: false, steady: false })).toMatchObject({ label: 'Estimated position', from: 'Picked point', ray: false });
});

test('three readings, and what is not known', () => {
  const of = (o: Partial<Plane> = {}) => readingsOf(plane(o)).map((r) => [r.label, r.arrow, r.value, r.unit].filter(Boolean).join(' '));
  expect(of()).toEqual(['Altitude FL146', 'Speed 367 kt', 'Climbing up 2,900 ft/min']);
  expect(of({ level: '3,200 ft', vs: -1240 })).toEqual(['Altitude 3,200 ft', 'Speed 367 kt', 'Descending down 1,200 ft/min']);
  expect(of({ level: '3,200 ft GPS', vs: 20, gs: 0 })).toEqual(['Altitude 3,200 ft GPS', 'Speed 0 kt', 'Vertical speed Level']);
  expect(of({ gs: null, vs: 0, vsKnown: false }).slice(1)).toEqual(['Speed', 'Vertical speed']);
  expect(readingsOf(plane({ gs: null })).map((r) => r.said)).toEqual(['Altitude, flight level 146', 'Speed, unavailable', 'Climbing, 2,900 feet per minute']);
});

test('the reported route, in doubt, half known, and none', () => {
  const lis = { origin: 'LIS', originCity: 'Lisbon', destination: 'GVA', destinationCity: 'Geneva' }, none = { origin: null, originCity: null, destination: null, destinationCity: null };
  const of = (o: Partial<Plane> = {}, live = true) => routeOf(plane(o), live);
  expect(of()).toEqual({ title: 'Reported route', tag: 'plain', ends: [{ code: 'MAD', city: 'Madrid' }, { code: 'ZRH', city: 'Zurich' }], progress: 0.4 });
  for (const v of [of({}, false), of({ fit: null })]) { expect(v.ends).toHaveLength(2); expect(v.progress).toBeUndefined(); }
  // Still in doubt when the news stops.
  for (const live of [true, false]) expect(of({ ...lis, fit: 'climbing' }, live)).toEqual({ title: 'Route uncertain', tag: 'doubt', line: 'Lisbon (LIS) to Geneva (GVA)', why: 'Climbing, so it may not be heading to Geneva.' });
  expect([of({ fit: 'away' }).why, of({ fit: 'position' }).why]).toEqual(['Flying away from the reported destination.', 'The position doesn’t fit this route.']);
  expect([of({ ...none, originCity: 'Lisbon' }).line, of({ ...none, destinationCity: 'Geneva' }).line]).toEqual(['From Lisbon', 'To Geneva']);
  expect(of({ ...none, routeStatus: 'pending' })).toEqual({ title: 'Looking up the route…' });
  expect([of({ ...none, routeStatus: 'pending' }, false).title, of({ ...none, routeStatus: 'error' }).title]).toEqual(['Route unavailable', 'Route unavailable']);
  expect(of({ ...none, routeStatus: 'none' })).toEqual({ title: 'Route unknown', line: 'No route listed for this callsign.' });
  expect(of({ ...none, routeStatus: 'none', callsign: null }).line).toBeUndefined();
  // The one line under the name says as much.
  expect([routeLine(plane({ ...lis, fit: 'climbing' })), routeLine(plane(lis))]).toEqual(['Possible route · LIS to GVA', 'Lisbon to Geneva · IBE631']);
});

test('the aircraft: only what the title does not say', () => {
  const line = (o: Partial<Plane>) => aircraftOf(plane(o)).line;
  expect(aircraftOf(plane())).toEqual({ registration: 'EC-LRG', line: 'Airbus' });
  expect(line({ airline: 'Swiss International Air Lines', name: 'Swiss A319' })).toBe('Airbus · Swiss International Air Lines');
  expect(line({ name: 'Cessna 172', type: 'C172', manufacturer: 'Cessna Aircraft Company', airline: null })).toBeNull();
  expect(line({ name: 'EC-LRG', airline: null })).toBe('Airbus A319');
  expect(aircraftOf(plane({ name: 'EC-LRG' })).registration).toBeNull();
  expect([callsignOf(plane()), callsignOf(plane({ callsign: 'EC-LRG' })), callsignOf(plane({ name: 'IBE631' }))]).toEqual(['IBE631', null, null]);
});

test('your history: each source by itself', () => {
  const of = (book: object, visits: any = null) => historyOf(plane(), { now: T, book: { log: [], loaded: true, failed: false, ...book } as any, visits });
  expect(of({ loaded: false })).toEqual({ sighting: 'Checking history…', visits: 'Checking history…' });
  expect(of({ loaded: false, failed: true }, 'failed')).toEqual({ sighting: 'History unavailable', visits: 'History unavailable' });
  expect(of({}, { count: 0, last: null })).toEqual({ sighting: 'No earlier sightings', visits: 'None yet' });
  expect(of({ log: [{ hex: 'a', at: T - 86400000 }, { hex: 'b', at: T }] }, { count: 4, last: T - 86400000 })).toEqual({ sighting: 'Yesterday at 20:38', visits: '4 visits · Last yesterday' });
  expect(of({}, { count: 1, last: T - 6 * 86400000 }).visits).toBe('1 visit · Last Thursday, 4 June');
});
