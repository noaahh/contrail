import { afterAll, test } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aircraftLocation, statsLocation } from './sources/readsb.js';
import { createSources } from './sources/index.js';
import { validateConfig } from './config.js';

const HOME = { lat: 47.3779, lon: 8.5403 };
const nowS = () => Date.now() / 1000;
const plane = (hex) => ({ hex, lat: HOME.lat + 0.05, lon: HOME.lon, alt_baro: 5000, seen_pos: 1, rssi: -12 });

// A tiny readsb/tar1090 and adsb.lol stand-in.
const seen = [];
const server = Bun.serve({
  port: 0,
  fetch(req) {
    const { pathname } = new URL(req.url);
    seen.push({ pathname, ua: req.headers.get('user-agent'), key: req.headers.get('x-api-key') });
    if (pathname === '/data/aircraft.json') return Response.json({ now: nowS(), messages: 1, aircraft: [plane('aaa111')] });
    if (pathname === '/data/stats.json') return Response.json({ last1min: { messages: 6000 } });
    if (pathname.startsWith('/v2/point/')) return Response.json({ now: Date.now(), ac: [plane('bbb222')], msg: 'No error' });
    return new Response('not here', { status: 404 });
  },
});
afterAll(() => server.stop(true));
const base = `http://localhost:${server.port}`;

test('readsb locations: base URL, direct URL, file path, stats next to them', () => {
  assert.equal(aircraftLocation({ url: 'http://pi.local:8080' }), 'http://pi.local:8080/data/aircraft.json');
  assert.equal(aircraftLocation({ url: 'http://pi.local:8080/' }), 'http://pi.local:8080/data/aircraft.json');
  assert.equal(aircraftLocation({ url: 'http://pi.local/tar1090/data/aircraft.json' }), 'http://pi.local/tar1090/data/aircraft.json');
  assert.equal(statsLocation({ url: 'http://pi.local:8080' }), 'http://pi.local:8080/data/stats.json');
  assert.equal(statsLocation({ path: '/run/readsb/aircraft.json' }), '/run/readsb/stats.json');
  assert.equal(statsLocation({ url: 'http://pi.local:8080', stats: false }), null);
  assert.equal(statsLocation({ url: 'http://pi.local/feed.json' }), null);
});

test('readsb over HTTP: epoch-second clock, message rate, own receiver by default', async () => {
  const config = validateConfig({ location: HOME, sources: [{ kind: 'readsb', url: base }] });
  const [src] = createSources(config);
  assert.equal(src.id, 'local');
  assert.equal(src.own, true);
  assert.equal(src.intervalMs, 1000);
  const { aircraft, stats, reception } = await src.pull();
  assert.deepEqual(src.can, { frames: false, reception: true, stats: true });
  assert.equal(aircraft.length, 1);
  assert.equal(aircraft[0].src, 'local');
  assert.ok(Math.abs(aircraft[0].pos_at - (Date.now() - 1000)) < 2000, 'seconds clock read as seconds');
  assert.equal(aircraft[0].rssi, undefined); // slimmed: how it is heard is a list of its own
  assert.deepEqual([reception[0].hex, reception[0].level], ['aaa111', -12]);
  assert.equal(stats.msgRate, 100);
});

test('readsb from a file on disk', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plane-gazing-readsb-'));
  writeFileSync(join(dir, 'aircraft.json'), JSON.stringify({ now: nowS(), aircraft: [plane('ccc333')] }));
  const [src] = createSources(validateConfig({ location: HOME, sources: [{ kind: 'readsb', path: join(dir, 'aircraft.json') }] }));
  const { aircraft, stats } = await src.pull();
  assert.equal(aircraft[0].hex, 'ccc333');
  assert.equal(stats.msgRate, null); // no stats.json there
});

test('adsb-api: point query around home, a User-Agent, epoch-millisecond clock', async () => {
  const config = validateConfig({ location: HOME, radiusNm: 25, sources: [{ kind: 'adsb-api', id: 'stand-in', url: `${base}/v2` }] });
  const [src] = createSources(config);
  assert.equal(src.intervalMs, 10000);
  assert.equal(src.own, false);
  const { aircraft, reception } = await src.pull();
  assert.deepEqual(src.can, { frames: false, reception: false, stats: false });
  assert.equal(reception, undefined); // the level in there is of somebody else's antenna
  assert.equal(aircraft[0].hex, 'bbb222');
  assert.ok(Math.abs(aircraft[0].pos_at - (Date.now() - 1000)) < 2000, 'milliseconds clock read as milliseconds');
  const req = seen.findLast((r) => r.pathname.startsWith('/v2/'));
  assert.equal(req.pathname, `/v2/point/${HOME.lat}/${HOME.lon}/25`);
  assert.match(req.ua, /^plane-gazing\//);
});

test('a source that answers with an error page fails its pull', async () => {
  const [src] = createSources(validateConfig({ sources: [{ kind: 'readsb', url: `${base}/missing/aircraft.json` }] }));
  await assert.rejects(src.pull(), /404/);
});

test('adsb-api: an apiKey is sent as x-api-key', async () => {
  const [src] = createSources(validateConfig({ location: HOME, sources: [{ kind: 'adsb-api', url: `${base}/v2`, apiKey: 'secret' }] }));
  assert.equal(src.whenIdle, 'pause');
  await src.pull();
  assert.equal(seen.findLast((r) => r.pathname.startsWith('/v2/')).key, 'secret');
});

test('a readsb that is not yours says nothing about how you hear', async () => {
  const [src] = createSources(validateConfig({ location: HOME, sources: [{ kind: 'readsb', url: base, own: false, stats: false }] }));
  assert.deepEqual(src.can, { frames: false, reception: false, stats: false });
  assert.equal((await src.pull()).reception, undefined);
});

test('readsb with frames sets can.frames and exposes a Beast client', () => {
  const [src] = createSources(validateConfig({ location: HOME, sources: [{ kind: 'readsb', url: base, frames: 'tcp://127.0.0.1:30005' }] }));
  assert.equal(src.can.frames, true);
  assert.equal(typeof src.frames?.subscribe, 'function');
  src.frames.close();
});
