import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createUpperAir, parseForecast, upperAirOptions, upperAirRoute } from './upper-air.js';

const HOME = { lat: 10.38, lon: 20.11 }; // a fixture, not anyone's home; fetch is faked, nothing goes out
const T0 = Date.parse('2026-12-12T18:00:00Z');

const body = (start = T0) => ({ hourly: {
  time: [0, 1, 2].map((i) => start / 1000 + i * 3600),
  temperature_250hPa: [-55, -56, null], relative_humidity_250hPa: [40, 45, 50], geopotential_height_250hPa: [10380, 10370, 10360],
  temperature_300hPa: [-45, -46, -47], relative_humidity_300hPa: [30, 30, 30],
} });

function setup({ options = { url: 'https://weather.example/v1/forecast' }, answer = () => Response.json(body()) } = {}) {
  let t = T0;
  const calls = [];
  const u = createUpperAir(options, HOME, {
    now: () => t, log: () => {},
    fetch: async (url) => { calls.push(new URL(url)); return answer(); },
  });
  return { u, calls, tick: (ms) => { t += ms; } };
}

test('off unless asked for, and then nothing is fetched', async () => {
  assert.equal(upperAirOptions(undefined), null);
  assert.equal(upperAirOptions(false), null);
  assert.deepEqual(upperAirOptions(true), { url: 'https://api.open-meteo.com/v1/forecast' });
  assert.deepEqual(upperAirOptions({ url: 'http://meteo.lan:8080/v1/forecast' }), { url: 'http://meteo.lan:8080/v1/forecast' });
  for (const bad of [{}, { url: 'ftp://x' }, { url: '' }, 'yes', 1, []]) assert.equal(upperAirOptions(bad, () => {}), null, JSON.stringify(bad));
  const { u, calls } = setup({ options: null });
  assert.deepEqual(await u.get(), { status: 'off' });
  assert.equal(calls.length, 0);
});

test('sends home rounded to the grid, keeps one forecast for an hour', async () => {
  const { u, calls, tick } = setup();
  const a = await u.get();
  assert.equal(a.status, 'ok');
  assert.equal(calls[0].searchParams.get('latitude'), '10.5');
  assert.equal(calls[0].searchParams.get('longitude'), '20');
  assert.deepEqual(a.hours[0].levels.map((l) => [l.hPa, l.heightM]), [[300, 9160], [250, 10380]], 'standard height when missing');
  assert.deepEqual(a.hours[2].levels.map((l) => l.hPa), [300], 'a level without temperature is left out');
  tick(30 * 60000); await u.get();
  assert.equal(calls.length, 1);
  tick(31 * 60000); await u.get();
  assert.equal(calls.length, 2, 'fetched again after an hour');
});

test('a failing service: stale for a while, then unavailable, retried at most every 10 minutes', async () => {
  let up = true;
  const { u, calls, tick } = setup({ answer: () => (up ? Response.json(body()) : new Response(null, { status: 502 })) });
  await u.get();
  up = false;
  tick(61 * 60000);
  const stale = await u.get();
  await Bun.sleep(0);
  assert.equal(stale.status, 'ok');
  assert.equal(stale.stale, true);
  await u.get();
  assert.equal(calls.length, 2, 'no retry straight after a failure');
  tick(6 * 3600000);
  assert.deepEqual(await u.get(), { status: 'unavailable' });
  assert.equal(calls.length, 3);
});

test('a garbled answer is a failure, and the route answers JSON', async () => {
  assert.throws(() => parseForecast({}, T0));
  const { u } = setup({ answer: () => Response.json({ error: true }) });
  const [, re, handler] = upperAirRoute(u);
  assert.ok(re.test('/api/upper-air'));
  const res = await handler(null, new Headers());
  assert.equal(res.headers.get('content-type'), 'application/json');
  assert.deepEqual(await res.json(), { status: 'unavailable' });
});
