import { afterAll, test } from 'bun:test';
import assert from 'node:assert/strict';
import { adsbdb, createLookup } from './lookup.js';
import { openStore } from './store.js';

// An adsbdb stand-in. /callsign/FLAKY fails until `flaky` runs out; /aircraft/hang never answers.
const log = [];
let inFlight = 0, maxInFlight = 0, flaky = 1, limited = 1;
const place = (iata, city, lat, lon) => ({ iata_code: iata, icao_code: `X${iata}`, municipality: city, name: `${city} Airport`, latitude: lat, longitude: lon });
const server = Bun.serve({
  port: 0,
  async fetch(req) {
    const path = new URL(req.url).pathname.replace('/v0', '');
    log.push({ path, ua: req.headers.get('user-agent'), at: Date.now() });
    maxInFlight = Math.max(maxInFlight, ++inFlight);
    try {
      await Bun.sleep(5);
      if (path === '/aircraft/hang') return await new Promise(() => {});
      if (path === '/callsign/FLAKY' && flaky-- > 0) return new Response('oops', { status: 502 });
      if (path === '/callsign/BUSY' && limited-- > 0) return new Response('slow down', { status: 429, headers: { 'Retry-After': '0' } });
      if (path.startsWith('/callsign/SWR') || path === '/callsign/FLAKY' || path === '/callsign/BUSY') return Response.json({ response: { flightroute: {
        callsign: path.split('/')[2], airline: { name: 'Swiss' },
        origin: place('ZRH', 'Zurich', 47.46, 8.55), destination: place('JFK', 'New York', 40.64, -73.78),
      } } });
      if (path === '/aircraft/4b1805') return Response.json({ response: { aircraft: {
        type: 'A220-300', icao_type: 'BCS3', manufacturer: 'Airbus', registration: 'HB-JCA', registered_owner: 'Swiss',
        url_photo: 'https://photos.example/1.jpg', url_photo_thumbnail: 'https://photos.example/1t.jpg',
      } } });
      return Response.json({ response: 'unknown' }, { status: 404 });
    } finally { inFlight--; }
  },
});
afterAll(() => server.stop(true));
const url = `http://localhost:${server.port}/v0`;

function setup({ store = openStore(null), delayMs = 20, timeoutMs = 300, clock, start = true } = {}) {
  const results = [];
  const lookup = createLookup({
    store: store.lookups, remote: adsbdb({ url, timeoutMs }), delayMs,
    onResult: (kind, key, e) => results.push([kind, key, e.status]), ...(clock && { now: clock }),
  });
  if (start) lookup.start();
  return { store, lookup, results };
}
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(5)) if (fn()) return;
  assert.fail('timed out');
};

test('found, not on file, and a cache hit after a restart without asking again', async () => {
  const { store, lookup, results } = setup();
  assert.equal(lookup.get('route', 'SWR8', 1000), undefined); // pending
  assert.equal(lookup.get('route', 'NOPE1', 2000), undefined);
  await until(() => results.length === 2);
  const r = lookup.get('route', 'SWR8');
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.data.origin, { code: 'ZRH', icao: 'XZRH', city: 'Zurich', name: 'Zurich Airport', lat: 47.46, lon: 8.55 });
  assert.equal(r.data.airline, 'Swiss');
  assert.equal(lookup.get('route', 'NOPE1').status, 'none');
  assert.match(log.at(-1).ua, /^plane-gazing\//);
  await lookup.stop();

  const n = log.length;
  const again = setup({ store }); // same store, new process
  assert.equal(again.lookup.get('route', 'SWR8').status, 'ok');
  assert.equal(again.lookup.get('route', 'NOPE1').status, 'none');
  await Bun.sleep(50);
  assert.equal(log.length, n, 'no request for cached answers');
  await again.lookup.stop();
});

test('one request at a time, closest first, with a pause between requests', async () => {
  const { lookup, results } = setup({ delayMs: 30, start: false });
  const start = log.length;
  lookup.get('route', 'SWR100', 50000);
  lookup.get('route', 'SWR101', 900);
  lookup.get('route', 'SWR102', 20000);
  lookup.get('route', 'SWR103', 100);
  lookup.get('route', 'SWR100', 60000); // asked again from further out: keeps its best priority
  lookup.start();
  await until(() => results.length === 4);
  assert.deepEqual(log.slice(start).map((r) => r.path), ['/callsign/SWR103', '/callsign/SWR101', '/callsign/SWR102', '/callsign/SWR100']);
  assert.equal(maxInFlight, 1);
  const gaps = log.slice(start).map((r, i, all) => i && r.at - all[i - 1].at).slice(1);
  assert.ok(gaps.every((g) => g >= 30), `gaps ${gaps}`);
  await lookup.stop();
});

test('a hanging request times out and does not block the queue', async () => {
  const { lookup, results } = setup({ timeoutMs: 200 });
  lookup.get('aircraft', 'hang', 0);
  lookup.get('route', 'SWR200', 1);
  await until(() => results.length === 2);
  assert.deepEqual(results, [['aircraft', 'hang', 'error'], ['route', 'SWR200', 'ok']]);
  assert.equal(lookup.get('aircraft', 'hang').status, 'error'); // shown as failed until the retry
  await lookup.stop();
});

test('failures are retried with backoff; a 429 pauses the queue', async () => {
  let t = Date.now();
  const { lookup, results } = setup({ clock: () => t });
  lookup.get('route', 'FLAKY', 0);
  await until(() => results.length === 1);
  assert.equal(lookup.get('route', 'FLAKY').status, 'error');
  assert.equal(lookup.pending(), 0, 'not retried before its time');
  t += 61000; // after the first retry delay
  assert.equal(lookup.get('route', 'FLAKY').status, 'error');
  await until(() => results.length === 2);
  assert.equal(lookup.get('route', 'FLAKY').status, 'ok');

  t += 8 * 24 * 3600000; // a week later the route is old: refreshed, and the refresh fails
  flaky = 1;
  assert.equal(lookup.get('route', 'FLAKY').status, 'ok');
  await until(() => results.length === 3);
  assert.equal(lookup.get('route', 'FLAKY').status, 'ok', 'the old answer is still served');
  assert.equal(lookup.pending(), 0, 'and not asked for again before its retry time');
  t += 121000; // second failure in a row: two minutes
  lookup.get('route', 'FLAKY');
  await until(() => results.length === 4);
  assert.equal(lookup.get('route', 'FLAKY').data.airline, 'Swiss');

  lookup.get('route', 'BUSY', 0);
  await until(() => results.length === 5);
  assert.equal(results[4][2], 'error');
  lookup.get('route', 'SWR300', 0); // Retry-After: 0 is honoured, not the default minute
  await until(() => results.length === 6, 1000);
  await lookup.stop();
});

test('waiting for an answer for the flight card; details are compact', async () => {
  const { lookup } = setup();
  const e = await lookup.wait('aircraft', '4b1805', 2000);
  assert.equal(e.status, 'ok');
  assert.deepEqual(e.data, {
    registration: 'HB-JCA', type: 'A220-300', icaoType: 'BCS3', manufacturer: 'Airbus', owner: 'Swiss', country: null,
    photo: 'https://photos.example/1.jpg', thumbnail: 'https://photos.example/1t.jpg',
  });
  assert.equal((await lookup.wait('aircraft', '000000', 2000)).status, 'none');
  await lookup.stop();
});

test('a local tier answers first, without a request', async () => {
  const n = log.length;
  const lookup = createLookup({ store: openStore(null).lookups, local: [{ aircraft: (hex) => (hex === 'aaaaaa' ? { registration: 'HB-LOC' } : null) }], remote: adsbdb({ url }) });
  assert.deepEqual(lookup.get('aircraft', 'aaaaaa'), { status: 'ok', data: { registration: 'HB-LOC' } });
  assert.equal(lookup.pending(), 0);
  assert.equal(log.length, n);
});
