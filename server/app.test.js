import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { constants, gunzipSync } from 'node:zlib';
import { createApp } from './app.js';
import { validateConfig } from './config.js';
import { openStore } from './store.js';
import { VISIT_IDLE_MS } from './visits.js';

const HOME = { lat: 47.3779, lon: 8.5403, alt: 408 };
const M_LAT = 111195;

// adsbdb stand-in, as a fetch function: SWR8 has a route, 4b1805 has details, the rest is unknown.
const requests = [];
async function fakeFetch(url) {
  const path = new URL(url).pathname;
  requests.push(path);
  if (path.endsWith('/callsign/SWR8')) return Response.json({ response: { flightroute: {
    airline: { name: 'Swiss' },
    origin: { iata_code: 'ZRH', icao_code: 'LSZH', municipality: 'Zurich', latitude: 47.46, longitude: 8.55 },
    destination: { iata_code: 'JFK', icao_code: 'KJFK', municipality: 'New York', latitude: 40.64, longitude: -73.78 },
  } } });
  if (path.endsWith('/aircraft/4b1805')) return Response.json({ response: { aircraft: {
    type: 'A220-300', icao_type: 'BCS3', manufacturer: 'Airbus', registration: 'HB-JCA', registered_owner: 'Swiss International Air Lines',
    url_photo: 'https://photos.example/1.jpg',
  } } });
  return Response.json({ response: 'unknown' }, { status: 404 });
}

const THREE = [
  { hex: '4b1805', flight: 'SWR8 ', t: 'BCS3', lat: HOME.lat + 0.02, lon: HOME.lon, alt_baro: 9000, gs: 300, track: 0 },
  { hex: 'aaaaaa', lat: HOME.lat + 0.3, lon: HOME.lon, alt_baro: 30000 }, // no callsign
  { hex: 'bbbbbb', flight: 'XYZ1', lat: HOME.lat - 0.3, lon: HOME.lon, alt_baro: 20000 },
];

function setup({ aircraft = THREE, config = {}, ...opts } = {}) {
  let list = aircraft;
  const source = { id: 'test', kind: 'adsb-api', own: false, intervalMs: 60000,
    pull: async () => ({ aircraft: list.map((a) => ({ pos_at: Date.now(), ...a, src: 'test' })) }) };
  const app = createApp(validateConfig({ location: HOME, airports: [], lookup: { delayMs: 0 }, ...config }), { store: openStore(null), sources: [source], fetch: fakeFetch, ...opts });
  const get = async (path, init = {}) => app.handle(new Request(`http://x${path}`, init));
  return { app, get, set: (next) => { list = next; } };
}
const until = async (fn, ms = 2000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(5)) if (await fn()) return;
  assert.fail('timed out');
};

test('snapshot: built once per feed change, gzipped once, enriched with routes and details', async () => {
  const more = Array.from({ length: 20 }, (_, i) => ({ hex: `f${String(i).padStart(5, '0')}`, lat: HOME.lat - 0.5 - i / 100, lon: HOME.lon, alt_baro: 35000 }));
  const { app, get } = setup({ aircraft: [...THREE, ...more] });
  await app.feed.refresh();
  const a = app.current(), b = app.current();
  assert.equal(a, b, 'same snapshot until the feed changes');
  const z1 = await get('/api/aircraft', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(z1.headers.get('content-encoding'), 'gzip');
  assert.equal(app.current().gz?.length, (await z1.arrayBuffer()).byteLength, 'gzip kept with the snapshot');
  assert.equal(JSON.parse(gunzipSync(app.current().gz)).ac.length, 23);
  await app.feed.refresh();
  assert.notEqual(app.current().version, a.version);

  let snap = JSON.parse(app.current().full);
  const by = (hex) => snap.ac.find((x) => x.hex === hex);
  assert.equal('route' in by('4b1805'), false, 'pending: no route key yet');
  assert.equal(by('aaaaaa').route, null, 'no callsign: no route');
  app.lookup.start();
  await until(() => app.lookup.pending() === 0 && requests.length >= 5);
  await app.feed.refresh();
  snap = JSON.parse((await (await get('/api/aircraft')).text()));
  assert.deepEqual(by('4b1805').route.destination, { code: 'JFK', icao: 'KJFK', city: 'New York', lat: 40.64, lon: -73.78 });
  assert.equal(by('4b1805').route.origin.code, 'ZRH');
  assert.equal(by('4b1805').route.airline, 'Swiss');
  assert.equal(by('4b1805').owner, 'Swiss International Air Lines');
  assert.equal(by('4b1805').model, 'Airbus A220-300');
  assert.equal(by('bbbbbb').route, null, 'not on file');
  // closest first: the route of the nearest plane was asked for before the others
  assert.equal(requests[0], '/v0/callsign/SWR8');
  assert.deepEqual(snap.airports, []);
  await app.stop();
});

test('/api/flight: details for the flight card, waiting for the lookup', async () => {
  const { app, get } = setup();
  app.lookup.start();
  assert.deepEqual(await (await get('/api/flight/4B1805')).json(), {
    hex: '4b1805', status: 'ok', aircraft: {
      registration: 'HB-JCA', type: 'A220-300', icaoType: 'BCS3', manufacturer: 'Airbus', owner: 'Swiss International Air Lines',
      country: null, photo: 'https://photos.example/1.jpg', thumbnail: null,
    },
  });
  assert.equal((await (await get('/api/flight/cccccc')).json()).status, 'none');
  assert.equal((await get('/api/flight/nothex')).status, 404);
  await app.stop();
});

test('passes are recorded from the feed and served by /api/history and /api/stats', async () => {
  const { app, get, set } = setup({ aircraft: [] });
  const t0 = Date.now();
  // overhead at 1 km, going north at 200 m/s, reported every 10 s
  const source = app.feed;
  for (let y = -12000; y <= 12000; y += 2000) {
    set([{ hex: '4b1805', flight: 'SWR8', t: 'BCS3', r: 'HB-JCA', lat: HOME.lat + y / M_LAT, lon: HOME.lon + 1000 / 75000, alt_baro: 9000, alt_geom: 9000, pos_at: t0 - 60000 + y * 5 }]);
    await source.refresh();
  }
  app.recorder.sweep(t0 + 10 * 60000);
  const h = await (await get('/api/history?limit=5')).json();
  assert.equal(h.passes.length, 1);
  assert.equal(h.today, 1);
  assert.deepEqual((await (await get(`/api/history?until=${h.passes[0].at}`)).json()).passes, []);
  assert.equal(h.passes[0].callsign, 'SWR8');
  assert.ok(h.passes[0].dist < 1100);
  assert.equal(h.passes[0].originCity, undefined, 'no route on file yet');
  app.lookup.start();
  await until(async () => (await (await get('/api/history')).json()).passes[0].destinationCity);
  const routed = (await (await get('/api/history')).json()).passes[0];
  assert.deepEqual([routed.origin, routed.originCity, routed.destination, routed.destinationCity], ['ZRH', 'Zurich', 'JFK', 'New York']);
  const st = await (await get('/api/stats')).json();
  assert.equal(st.totals.passes, 1);
  assert.deepEqual(st.topTypes.map((t) => t.type), ['BCS3']);
  assert.equal(st.days[0].heard, 1);
  await app.stop();
});

test('sightings endpoints: idempotent PUT, DELETE this one only, profile, JSON only', async () => {
  const { app, get } = setup({ corsOrigins: ['https://web.example'] });
  const send = (method, path, body, type = 'application/json') => get(path, { method, headers: { 'Content-Type': type }, body: JSON.stringify(body) });
  const now = Date.now(), DAY = 86400000;
  const put = (id, e) => send('PUT', `/api/sightings/${id}`, e);
  const a = await (await put('s1', { hex: 'abc123', callsign: 'SWR8', at: now - DAY })).json();
  assert.deepEqual([a.id, a.hex, a.callsign], ['s1', 'abc123', 'SWR8']);
  assert.equal((await (await put('s1', { hex: 'abc123', at: now })).json()).at, now - DAY); // a retry changes nothing
  assert.equal((await put('s2', { hex: 'abc123', callsign: 'SWR8', at: now })).status, 200);
  assert.equal((await put('bad id', { hex: 'abc123' })).status, 400);
  assert.equal((await put('s3', { hex: 'nope!' })).status, 400);
  assert.equal((await send('PUT', '/api/sightings/s4', { hex: 'abc123' }, 'text/plain')).status, 415);
  assert.deepEqual((await (await get('/api/sightings')).json()).map((e) => e.id), ['s2', 's1']);
  const place = { kind: 'away', lat: 46.20439, lon: 6.14316 }, at = (id) => get(`/api/sightings/${id}/place`, { method: 'DELETE' });
  assert.deepEqual((await (await put('s2', { hex: 'abc123', callsign: 'SWR8', at: now, place })).json()).place, { kind: 'away', lat: 46.204, lon: 6.143 });
  assert.deepEqual([(await at('s2')).status, (await at('s2')).status, (await at('nope')).status], [204, 204, 404]);
  assert.equal('place' in await (await put('s2', { hex: 'abc123', callsign: 'SWR8', at: now, place })).json(), false);
  assert.equal((await get('/api/sightings/s2', { method: 'DELETE' })).status, 204);
  assert.equal((await get('/api/sightings/s2', { method: 'DELETE' })).status, 204); // again: still fine
  assert.deepEqual((await (await get('/api/sightings')).json()).map((e) => e.id), ['s1']);
  assert.deepEqual(await (await get('/api/profile/ABC123')).json(), { hex: 'abc123', visits: { count: 0, first: null, last: null } });
  assert.equal((await get('/api/profile/nope!')).status, 404);
  const pre = await get('/api/sightings/s1', { method: 'OPTIONS', headers: { Origin: 'https://web.example' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-methods'), 'PUT, DELETE');
  await app.stop();
});

test('the seen API from before sightings still works for an older build', async () => {
  const { app, get } = setup();
  const send = (method, path, body) => get(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await send('PUT', '/api/seen/abc123', { callsign: 'SWR8', at: 5 })).status, 200);
  assert.equal((await send('PUT', '/api/seen/abc123', { callsign: 'SWR8', at: 6 })).status, 200); // same encounter: still one
  const imported = await (await send('POST', '/api/seen', [{ hex: 'abc123', callsign: 'OLD', at: 1 }, { hex: 'def456', type: 'A320', at: 2 }])).json();
  assert.equal(imported.imported, 2);
  assert.deepEqual(imported.seen.map((e) => [e.hex, e.callsign]), [['abc123', 'SWR8'], ['def456', null]]); // the latest per aircraft
  assert.equal((await send('POST', '/api/seen', [{ hex: 'def456', at: 2 }])).status, 200);
  assert.equal((await (await get('/api/sightings')).json()).length, 3); // imported once
  assert.equal((await get('/api/seen/abc123', { method: 'DELETE' })).status, 204); // takes back the latest only
  assert.deepEqual((await (await get('/api/seen')).json()).map((e) => [e.hex, e.callsign]), [['def456', null], ['abc123', 'OLD']]);
  await app.stop();
});

// Reads server-sent events off a response body until `want` of them arrived.
async function readEvents(res, want, { gzip = false, ms = 3000 } = {}) {
  const reader = res.body.getReader();
  let raw = Buffer.alloc(0);
  const end = Date.now() + ms;
  for (;;) {
    const text = gzip ? gunzipSync(raw, { finishFlush: constants.Z_SYNC_FLUSH }).toString() : raw.toString();
    const events = text.split('\n\n').slice(0, -1).map((block) => Object.fromEntries(block.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)])));
    if (events.length >= want || Date.now() > end) { reader.cancel(); return events; }
    const { value, done } = await Promise.race([reader.read(), Bun.sleep(end - Date.now()).then(() => ({ done: true }))]);
    if (done) { reader.cancel(); return events; }
    raw = Buffer.concat([raw, value]);
  }
}

test('/api/stream: framing, a push per change at most every minPushMs, airports only when changed, heartbeat', async () => {
  const { app, get } = setup({ minPushMs: 100, heartbeatMs: 150 });
  await app.feed.refresh();
  const res = await get('/api/stream');
  assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-cache, no-transform');
  assert.equal(res.headers.get('x-accel-buffering'), 'no');
  assert.equal(res.headers.get('content-encoding'), null);
  assert.equal(app.stream.clients(), 1);
  const started = Date.now();
  setTimeout(() => { app.feed.refresh(); app.feed.refresh(); app.feed.refresh(); }, 20); // a burst of changes
  const events = await readEvents(res, 5);
  assert.deepEqual(events[0], { retry: '3000' });
  assert.equal(events[1].event, 'airports');
  assert.deepEqual(JSON.parse(events[1].data), []);
  assert.equal(events[2].event, 'snapshot');
  const snap = JSON.parse(events[2].data);
  assert.deepEqual(Object.keys(snap), ['now', 'ac', 'sources']);
  assert.equal(snap.ac.length, 3);
  assert.equal(events[3].event, 'snapshot'); // the burst, as one push
  assert.equal(events[4].event, 'ping');
  assert.ok(Date.now() - started >= 150);
  await Bun.sleep(20);
  assert.equal(app.stream.clients(), 0, 'gone when the browser leaves');
  await app.stop();
});

test('/api/stream with gzip: every event decodes as it arrives', async () => {
  const { app, get } = setup({ minPushMs: 10, heartbeatMs: 60000 });
  await app.feed.refresh();
  const res = await get('/api/stream', { headers: { 'Accept-Encoding': 'gzip, deflate, br' } });
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  setTimeout(() => app.feed.refresh(), 20);
  const events = await readEvents(res, 4, { gzip: true });
  assert.deepEqual(events.map((e) => e.event ?? 'retry'), ['retry', 'airports', 'snapshot', 'snapshot']);
  assert.equal(JSON.parse(events[3].data).ac.length, 3);
  await app.stop();
});

test('public sources pause while no browser is watching; a request wakes them', async () => {
  let pulls = 0;
  const source = { id: 'pub', kind: 'adsb-api', own: false, intervalMs: 20, whenIdle: 'pause', pull: async () => (pulls++, { aircraft: [] }) };
  const own = { id: 'garden', kind: 'readsb', own: true, intervalMs: 20, whenIdle: 'poll', pull: async () => ({ aircraft: [] }) };
  const app = createApp(validateConfig({ location: HOME, airports: [], lookup: { url: null } }), { store: openStore(null), sources: [source, own] });
  app.start();
  await Bun.sleep(100);
  assert.equal(pulls, 0);
  assert.ok(app.feed.snapshot().sources[1].at > 0, 'own receiver polls regardless');
  await app.handle(new Request('http://x/api/aircraft'));
  await Bun.sleep(1200);
  assert.ok(pulls > 0, 'resumed');
  await app.stop();
});

// --- places away from home ---

const GENEVA = 'lat=46.2049&lon=6.1432', MILAN = 'lat=45.4642&lon=9.19', MUNICH = 'lat=48.1351&lon=11.582';

// visitSource for createApp: a public source per visited place, recording what it was built from.
// planes(centre): what it reports, around the area's centre.
function visitor({ intervalMs = 60000, planes = (c) => [{ hex: 'c0ffee', flight: 'SWR8', lat: c.lat + 0.01, lon: c.lon, alt_baro: 9000 }] } = {}) {
  const made = [];
  const visitSource = (def, area) => {
    const s = { id: def.id, kind: def.kind, own: def.own, intervalMs, whenIdle: def.whenIdle, def, area, pulls: 0,
      pull: async () => (s.pulls++, { aircraft: planes(area.location).map((a) => ({ pos_at: Date.now(), ...a, src: def.id })) }) };
    made.push(s);
    return s;
  };
  return { made, visitSource };
}

test('?lat=&lon=: home unless far from it; a far place gets its own feed, shared per 0.1° cell', async () => {
  const v = visitor();
  const { app, get } = setup({ visitSource: v.visitSource });
  await app.feed.refresh();
  const hexes = async (path) => JSON.parse(await (await get(path)).text()).ac.map((a) => a.hex).sort();
  const near = `lat=${HOME.lat + 0.1}&lon=${HOME.lon}`; // 11 km, within radiusNm / 4
  for (const q of ['', 'lat=abc&lon=1', 'lat=95&lon=7', 'lat=46.2', near]) {
    assert.deepEqual(await hexes(`/api/aircraft?${q}`), ['4b1805', 'aaaaaa', 'bbbbbb'], q);
  }
  assert.equal(app.visits.list().length, 0);

  const first = JSON.parse(await (await get(`/api/aircraft?${GENEVA}`)).text());
  assert.deepEqual(Object.keys(first), ['now', 'ac', 'sources', 'airports'], 'the same shape as home');
  assert.equal(app.visits.list().length, 1);
  const [s] = v.made;
  assert.deepEqual(s.area, { location: { lat: 46.2, lon: 6.1 }, radiusNm: 60 });
  assert.deepEqual([s.def.id, s.def.url, s.def.intervalMs, s.def.own, s.def.whenIdle], ['adsb.lol', 'https://api.adsb.lol/v2', 10000, false, 'pause']);
  await app.visits.list()[0].feed.refresh();
  assert.deepEqual(await hexes('/api/aircraft?lat=46.17&lon=6.08'), ['c0ffee'], 'same cell, same area');
  assert.equal(app.visits.list().length, 1);
  assert.deepEqual(await hexes('/api/aircraft'), ['4b1805', 'aaaaaa', 'bbbbbb'], 'home unchanged');

  // A lookup result reaches the area's snapshot without waiting for the next rebuild.
  app.lookup.start();
  await until(async () => JSON.parse(await (await get(`/api/aircraft?${GENEVA}`)).text()).ac[0].route?.airline === 'Swiss');
  await app.stop();
  assert.equal(app.visits.list().length, 0, 'stop closes every area');
});

test('visited places use the first adsb-api source from config, or adsb.lol with only a receiver', async () => {
  const keyed = visitor();
  const a = setup({ visitSource: keyed.visitSource, config: { sources: [
    { kind: 'readsb', url: 'http://pi.local' }, { kind: 'adsb-api', url: 'https://api.airplanes.live/v2', apiKey: 'k', intervalMs: 6000 }, { kind: 'adsb-api' },
  ] } });
  await a.get(`/api/aircraft?${GENEVA}`);
  assert.deepEqual([keyed.made[0].def.id, keyed.made[0].def.apiKey, keyed.made[0].def.intervalMs], ['airplanes.live', 'k', 6000]);
  await a.app.stop();
  const bare = visitor();
  const b = setup({ visitSource: bare.visitSource, config: { sources: [{ kind: 'readsb', url: 'http://pi.local' }] } });
  await b.get(`/api/aircraft?${GENEVA}`);
  assert.deepEqual([bare.made[0].def.id, bare.made[0].def.kind, bare.made[0].def.own, bare.made[0].def.whenIdle], ['adsb.lol', 'adsb-api', false, 'pause']);
  await b.app.stop();
});

test('/api/stream?lat=&lon=: the area streams its own snapshot; with every area streamed, a new place gets 503', async () => {
  const v = visitor();
  const { app, get } = setup({ visitSource: v.visitSource, minPushMs: 10, heartbeatMs: 60000 });
  const geneva = await get(`/api/stream?${GENEVA}`);
  setTimeout(() => app.visits.list()[0].feed.refresh(), 20);
  const events = await readEvents(geneva, 4);
  assert.deepEqual(events.map((e) => e.event ?? 'retry'), ['retry', 'airports', 'snapshot', 'snapshot']);
  assert.deepEqual(JSON.parse(events[3].data).ac.map((a) => a.hex), ['c0ffee']);
  assert.equal(app.stream.clients(), 0, "not one of home's browsers");

  const a = await get(`/api/stream?${GENEVA}`), b = await get(`/api/stream?${MILAN}`);
  assert.deepEqual(app.visits.list().map((x) => x.clients()), [1, 1]);
  const full = await get(`/api/aircraft?${MUNICH}`);
  assert.equal(full.status, 503);
  assert.equal(await full.text(), 'too many places watched at once');
  assert.equal((await get(`/api/stream?${MUNICH}`)).status, 503);
  assert.equal((await get('/api/aircraft')).status, 200, 'home is always served');
  await a.body.cancel();
  assert.equal((await get(`/api/aircraft?${MUNICH}`)).status, 200, 'Geneva, no longer streamed, made room');
  assert.deepEqual(app.visits.list().map((x) => x.centre), [{ lat: 45.5, lon: 9.2 }, { lat: 48.1, lon: 11.6 }]);
  await b.body.cancel();
  await app.stop();
});

test("home's public source keeps polling while a visited place is watched, so passes over home are still recorded; idle areas are closed", async () => {
  let homePulls = 0;
  const pub = { id: 'adsb.lol', kind: 'adsb-api', own: false, intervalMs: 20, whenIdle: 'pause', pull: async () => (homePulls++, { aircraft: [] }) };
  const v = visitor({ intervalMs: 20 });
  const app = createApp(validateConfig({ location: HOME, airports: [], lookup: { url: null } }), { store: openStore(null), sources: [pub], visitSource: v.visitSource });
  app.start();
  assert.equal((await app.handle(new Request(`http://x/api/aircraft?${GENEVA}`))).status, 200);
  await Bun.sleep(150);
  assert.ok(homePulls > 1, 'home polls too');
  assert.ok(v.made[0].pulls > 1, 'the area polls');
  app.visits.reap(Date.now() + VISIT_IDLE_MS - 1000);
  assert.equal(app.visits.list().length, 1, 'looked at recently');
  app.visits.reap(Date.now() + VISIT_IDLE_MS + 1);
  assert.equal(app.visits.list().length, 0);
  const pulls = v.made[0].pulls;
  await Bun.sleep(60);
  assert.equal(v.made[0].pulls, pulls, 'its feed stopped');
  const homeNow = homePulls;
  await Bun.sleep(1200); // home's source checks again once a second while paused
  assert.ok(homePulls - homeNow <= 1, 'home rests again once nobody looks anywhere');
  await app.stop();
});

test('visited places record no passes and count nothing in the daily stats', async () => {
  // Overhead at 1 km from the area's centre, going north, as in the home pass test.
  let y = -12000;
  const t0 = Date.now();
  const v = visitor({ planes: (c) => [{ hex: '4b1805', flight: 'SWR8', t: 'BCS3', lat: c.lat + y / M_LAT, lon: c.lon + 1000 / 75000, alt_baro: 9000, alt_geom: 9000, pos_at: t0 - 60000 + y * 5 }] });
  const { app, get } = setup({ aircraft: [], visitSource: v.visitSource });
  await get(`/api/aircraft?${GENEVA}`);
  const [area] = app.visits.list();
  for (; y <= 12000; y += 2000) await area.feed.refresh();
  assert.equal(area.feed.snapshot().ac.length, 1, 'the area saw it');
  app.recorder.sweep(t0 + 10 * 60000);
  assert.deepEqual((await (await get('/api/history')).json()).passes, []);
  const st = await (await get('/api/stats')).json();
  assert.equal(st.totals.passes, 0);
  assert.equal(st.days[0]?.heard ?? 0, 0);
  await app.stop();
});

test('tracks: recorded from every pull, read back, and never all deleted by mistake', async () => {
  const { app, get, set } = setup(), t = Date.now() - 60000;
  for (let i = 0; i < 5; i++) { set(THREE.map((a) => ({ ...a, lon: a.lon + i * 0.01, pos_at: t + i * 5000 }))); await app.feed.refresh(); }
  const { tracks, more, now } = await (await get('/api/tracks')).json();
  assert.equal(more, false);
  assert.ok(now > t);
  assert.deepEqual(tracks.map((x) => x.hex).sort(), ['4b1805', 'aaaaaa', 'bbbbbb']);
  assert.equal((await (await get('/api/tracks?hex=4b1805')).json()).tracks.length, 1);
  assert.equal((await (await get('/api/tracks/usage')).json()).ages[0].tracks, 3);
  for (const q of ['', '?before=', '?before=x', '?before=0', `?before=${now + 1e7}`]) assert.equal((await get(`/api/tracks${q}`, { method: 'DELETE' })).status, 400, q);
  const post = (body, type = 'application/json') => get('/api/tracks/compact', { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });
  for (const b of [{}, null, { before: 'x' }]) assert.equal((await post(b)).status, 400);
  assert.equal((await post({ before: now }, 'text/plain')).status, 415);
  assert.deepEqual(await (await post({ before: now })).json(), { tracks: 3, more: false });
  assert.deepEqual(await (await get(`/api/tracks?before=${now}`, { method: 'DELETE' })).json(), { tracks: 3, more: false });
  assert.deepEqual((await (await get('/api/tracks')).json()).tracks, []);
});
