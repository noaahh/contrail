import { expect, test } from 'bun:test';
import { airportCode, airportMiddle, endsInUse, runwayStrips } from './airports.js';
import { distance } from './geo.js';

const end = (id, lat, lon, hdg) => ({ id, lat, lon, hdg });
const FIELD = {
  icao: 'XXXX', name: 'Field', landing: [{ id: '14' }], departing: [{ id: '28' }],
  runways: [end('14', 47.48, 8.53, 137), end('32', 47.46, 8.56, 317), end('28', 47.457, 8.57, 275), end('10', 47.459, 8.54, 95), end('34', 47.44, 8.55, 334)],
};
test('each runway once, with its other end, or 2.5 km where that is not known', () => {
  const s = runwayStrips(FIELD);
  expect(s.map((x) => [x.a.id, x.b.id, x.inUse])).toEqual([['14', '32', true], ['28', '10', true], ['34', undefined, false]]);
  expect(Math.round(distance(s[2].a, s[2].b))).toBe(2500);
  expect([...endsInUse(FIELD)]).toEqual([['14', 'landing'], ['28', 'departing']]);
});
test('an airport without runways has no middle, and a code all the same', () => {
  expect(airportMiddle({})).toBeNull();
  expect(runwayStrips({})).toEqual([]);
  expect(airportMiddle({ runways: [end('a', 1, 2, 0), end('b', 3, 4, 180)] })).toEqual({ lat: 2, lon: 3 });
  expect([airportCode(FIELD), airportCode({ ...FIELD, iata: 'XXX' }), airportCode({ name: 'Field' })]).toEqual(['XXXX', 'XXX', 'Field']);
});
