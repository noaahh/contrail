import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { classify, components, createAirports } from './airports.js';

const RAD = Math.PI / 180, R = 6371000;
// Thresholds and true headings from OurAirports, as they would sit in config.json.
const zrh = {
  icao: 'LSZH', name: 'Zurich', elevFt: 1417,
  runways: [
    { id: '10', lat: 47.4589, lon: 8.53747, hdg: 96 }, { id: '28', lat: 47.4566, lon: 8.57045, hdg: 276 },
    { id: '14', lat: 47.4831, lon: 8.53473, hdg: 137 }, { id: '32', lat: 47.4613, lon: 8.56446, hdg: 317 },
    { id: '16', lat: 47.4756, lon: 8.53595, hdg: 155 }, { id: '34', lat: 47.4454, lon: 8.55673, hdg: 335 },
  ],
  landingOptions: ['14', '28', '34'],
  concepts: { 14: 'Nordkonzept', 28: 'Ostkonzept', 34: 'Südkonzept' },
};
const bsl = {
  icao: 'LFSB', name: 'Basel', elevFt: 885,
  runways: [
    { id: '15', lat: 47.6177, lon: 7.50986, hdg: 155 }, { id: '33', lat: 47.5859, lon: 7.53196, hdg: 335 },
    { id: '07', lat: 47.5879, lon: 7.51687, hdg: 77 }, { id: '25', lat: 47.5914, lon: 7.53911, hdg: 257 },
  ],
  landingOptions: ['15', '33'],
  concepts: {},
};
// A point `m` metres from runway end `id` along its heading (negative = before the threshold).
function at(ap, id, m) {
  const r = ap.runways.find((x) => x.id === id);
  return {
    lat: r.lat + (m * Math.cos(r.hdg * RAD)) / R / RAD,
    lon: r.lon + (m * Math.sin(r.hdg * RAD)) / (R * Math.cos(r.lat * RAD)) / RAD,
  };
}

test('classify: finals and departures at Zurich and Basel, overflights ignored', () => {
  assert.deepEqual(classify({ ...at(zrh, '14', -8000), alt_baro: 4000, track: 137, baro_rate: -700 }, zrh), { kind: 'landing', runway: '14' });
  assert.deepEqual(classify({ ...at(zrh, '28', 4000), alt_baro: 3500, track: 276, baro_rate: 2000 }, zrh), { kind: 'departing', runway: '28' });
  assert.deepEqual(classify({ ...at(zrh, '34', -6000), alt_baro: 3800, track: 335, baro_rate: -600 }, zrh), { kind: 'landing', runway: '34' });
  assert.deepEqual(classify({ ...at(bsl, '15', -9000), alt_baro: 3500, track: 155, baro_rate: -700 }, bsl), { kind: 'landing', runway: '15' });
  assert.equal(classify({ ...at(zrh, '14', -8000), alt_baro: 25000, track: 137, baro_rate: -700 }, zrh), null); // cruising over
  assert.equal(classify({ ...at(zrh, '14', -8000), alt_baro: 4000, track: 200, baro_rate: -700 }, zrh), null); // not lined up
  assert.equal(classify({ ...at(zrh, '14', -8000), alt_baro: 4000, track: 137, baro_rate: -700 }, bsl), null); // other airport
});

test('wind components: headwind positive, tailwind negative, calm or variable is null', () => {
  assert.deepEqual(components(140, 10, 137), { head: 10, cross: 1 });
  assert.deepEqual(components(320, 10, 137), { head: -10, cross: 1 });
  assert.deepEqual(components(227, 10, 137), { head: 0, cross: 10 });
  assert.equal(components('VRB', 4, 137), null);
  assert.equal(components(0, 0, 137), null);
});

test('runway use is counted per airport from observed traffic; no airports means nothing to do', async () => {
  const ap = createAirports([zrh, bsl]);
  ap.observe([{ hex: 'a', ...at(zrh, '14', -8000), alt_baro: 4000, track: 137, baro_rate: -700 }], 1000);
  const [z, b] = ap.summary(2000);
  assert.deepEqual(z.landing, [{ id: '14', n: 1 }]);
  assert.equal(z.concept, 'Nordkonzept');
  assert.deepEqual(b.landing, []);
  assert.equal(ap.summary(1000 + 16 * 60000)[0].landing.length, 0); // older than 15 minutes

  const none = createAirports([]);
  none.observe([{ hex: 'a', ...at(zrh, '14', -8000), alt_baro: 4000, track: 137, baro_rate: -700 }]);
  await none.pullMetars(); // no request without airports
  assert.deepEqual(none.summary(), []);
});

test('airports found later: update() switches the list, keeps counting, fetches their METARs; failures are logged once', async () => {
  const logs = [], requests = [];
  let next = Promise.reject(new Error('no airport data: offline'));
  const ap = createAirports([], { resolve: () => next, log: (m) => logs.push(m) });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    requests.push(url);
    return url.includes('LSZH') ? Response.json([{ icaoId: 'LSZH', rawOb: 'LSZH 111220Z 32008KT', obsTime: 1, wdir: 320, wspd: 8 }]) : new Response(null, { status: 204 });
  };
  try {
    await ap.update();
    await ap.update();
    assert.deepEqual(logs, ['airports: no airport data: offline']);
    assert.deepEqual(ap.summary(), []);

    next = Promise.resolve([zrh, bsl]);
    await ap.update();
    assert.deepEqual(ap.list().map((a) => a.icao), ['LSZH', 'LFSB']);
    assert.equal(requests.length, 1); // METARs right away, not at the next 5-minute pull
    ap.observe([{ hex: 'a', ...at(zrh, '14', -8000), alt_baro: 4000, track: 137, baro_rate: -700 }], 1000);
    const [z, b] = ap.summary(2000);
    assert.deepEqual(z.landing, [{ id: '14', n: 1 }]);
    assert.equal(z.metar.wdir, 320);
    assert.deepEqual(z.runways[2], { id: '14', lat: 47.4831, lon: 8.53473, hdg: 137 }); // for drawing the approach
    assert.equal(b.metar, null);

    // A field without any METAR answers 204 with no body: no error, just no weather.
    next = Promise.resolve([bsl]);
    await ap.update();
    assert.equal(logs.length, 1);
    assert.equal(ap.summary(2000)[0].metar, null);
    next = Promise.resolve([zrh]);
    await ap.update();
    assert.deepEqual(ap.summary(2000)[0].landing, []); // counts for airports dropped from the list go too
  } finally {
    globalThis.fetch = realFetch;
  }
});
