import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlaces, parseCodes, placeIndex } from './places.js';

const CSV = `"id","ident","type","name","latitude_deg","longitude_deg","municipality","icao_code","iata_code"
1,"LSZH","large_airport","Zurich Airport",47.458,8.548,"Zurich","LSZH","ZRH"
2,"EGLL","large_airport","London Heathrow Airport",51.47,-0.4543,"London","EGLL","LHR"
3,"XXOLD","closed","Old Field",50,8,"Nowhere","","OLD"
4,"LSZB","medium_airport","Bern Airport",46.914,7.497,"Bern","LSZB",""
5,"BAD","small_airport","No Position",,,"","","BAD"
`;

test('place index: by IATA and ICAO, closed and unplaced airports left out', () => {
  const index = placeIndex(CSV);
  assert.deepEqual(index.get('ZRH'), { name: 'Zurich Airport', city: 'Zurich', lat: 47.458, lon: 8.548 });
  assert.equal(index.get('LSZH'), index.get('ZRH'));
  assert.equal(index.get('LSZB').city, 'Bern');
  assert.equal(index.has('OLD'), false);
  assert.equal(index.has('BAD'), false);
});

test('codes from a query', () => {
  assert.deepEqual(parseCodes('zrh, LHR,LHR,,x,toolong,../a,LSZH'), ['ZRH', 'LHR', 'LSZH']);
  assert.deepEqual(parseCodes(null), []);
  assert.equal(parseCodes(Array.from({ length: 600 }, (_, i) => `A${String(i).padStart(3, '0')}`).join()).length, 500);
});

test('places from the cached airport data, unknown codes left out', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'contrail-places-'));
  writeFileSync(join(dir, 'airports.csv'), CSV);
  writeFileSync(join(dir, 'runways.csv'), '"id","airport_ref","airport_ident"\n');
  const places = createPlaces({ dir });
  const out = await places(['ZRH', 'LHR', 'NOPE']);
  assert.deepEqual(Object.keys(out), ['ZRH', 'LHR']);
  assert.equal(out.LHR.city, 'London');
});

test('without an airport cache the logbook can still list codes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'contrail-places-'));
  assert.deepEqual(createPlaces({ dir })(['ZRH']), {});
});
