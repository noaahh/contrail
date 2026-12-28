import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { FIELDS, normalize, reception } from './aircraft.js';
import { createFeed, merge } from './feed.js';
import { createApp } from './app.js';
import { validateConfig } from './config.js';
import { openStore } from './store.js';

const now = 1_800_000_000_000;
const HOME = { lat: 47.3779, lon: 8.5403, alt: 408 };
const area = { location: HOME, radiusNm: 60 };
const ac = (hex, extra) => ({ hex, lat: HOME.lat + 0.1, lon: HOME.lon, seen_pos: 2, ...extra });
const at = (hex, pos_at, src, extra) => ({ ...ac(hex, extra), pos_at, src });

test('normalize stamps position time from ms (adsb.lol) and s (readsb) clocks', () => {
  const [a] = normalize({ now, ac: [ac('a')] }, 'adsb.lol');
  const [b] = normalize({ now: now / 1000, aircraft: [ac('b')] }, 'local');
  assert.equal(a.pos_at, now - 2000);
  assert.equal(b.pos_at, now - 2000);
  assert.equal(normalize({ now, ac: [ac('c', { t: 'A320' })] }, 'adsb.lol')[0].t, 'A320'); // type code survives
  assert.equal(b.src, 'local');
  assert.equal(normalize({ now, ac: [{ hex: 'x' }] }, 'adsb.lol').length, 0); // no position
  assert.equal(normalize({ now, ac: [ac('old', { seen_pos: 75 })] }, 'adsb.lol').length, 0);
  assert.throws(() => normalize({ now, message: 'rate limited' }, 'adsb.lol'), /aircraft list/);
  assert.throws(() => normalize('<html>', 'local'));
});

test('normalize keeps only the fields the app reads, plus pos_at and src', () => {
  const upstream = ac('a', {
    flight: 'SWR123 ', r: 'HB-JNA', t: 'B77W', desc: 'BOEING 777-300ER', squawk: '1000', alt_baro: 'ground', alt_geom: 1500,
    gs: 0, track: 137, true_heading: 136, baro_rate: 0, geom_rate: 0,
    category: 'A5', nic: 8, rc: 186, version: 2, mlat: [], tisb: [], messages: 12345, seen: 0.1, rssi: -20.1, alert: 0, spi: 0,
  });
  const [a] = normalize({ now, ac: [upstream] }, 'adsb.lol');
  assert.deepEqual(Object.keys(a).sort(), [...FIELDS, 'pos_at', 'src'].sort());
  assert.equal(a.alt_baro, 'ground');
  assert.equal(a.gs, 0); // zero is a value, not a missing field
  assert.equal('seen_pos' in a, false);
});

test('reception: every aircraft heard, also without a position, and null for what is not said', () => {
  const list = reception({ now: now / 1000, aircraft: [
    ac('AB12CD', { flight: 'SWR1  ', rssi: -18.4, messages: 1204, seen: 0.5, type: 'adsb_icao' }),
    { hex: 'mute', rssi: -30, messages: 9, seen: 3, type: 'mode_s' },
    ac('lost', { seen_pos: 90, seen: 1 }), // still heard, its position too old
    { hex: 'gone', seen: 75 }, { flight: 'nohex' },
  ] });
  assert.deepEqual(list, [
    { hex: 'ab12cd', callsign: 'SWR1', level: -18.4, messages: 1204, heardAt: now - 500, posAt: now - 2000, via: 'adsb_icao' },
    { hex: 'mute', callsign: null, level: -30, messages: 9, heardAt: now - 3000, posAt: null, via: 'mode_s' },
    { hex: 'lost', callsign: null, level: null, messages: null, heardAt: now - 1000, posAt: null, via: null },
  ]);
  assert.throws(() => reception({ aircraft: [] }));
});

test('merge with N sources: fresher position wins, the earlier source on a tie, stale and far ones go', () => {
  const garden = [at('a', now - 1000, 'garden'), at('b', now - 5000, 'garden')];
  const balcony = [at('a', now - 1000, 'balcony'), at('c', now - 1000, 'balcony'), at('d', now - 3000, 'balcony')];
  const pub = [
    at('a', now - 1000, 'adsb.lol'),
    at('b', now - 2000, 'adsb.lol'),
    at('c', now - 1000, 'adsb.lol'),
    at('d', now - 500, 'adsb.lol'),
    at('old', now - 120000, 'adsb.lol'),
    at('far', now, 'adsb.lol', { lat: HOME.lat + 2 }),
  ];
  const out = Object.fromEntries(merge([garden, balcony, pub], area, now).map((a) => [a.hex, a.src]));
  assert.deepEqual(out, { a: 'garden', b: 'adsb.lol', c: 'balcony', d: 'adsb.lol' });
  // order is priority: the same lists the other way round
  assert.equal(merge([pub, balcony, garden], area, now).find((a) => a.hex === 'a').src, 'adsb.lol');
});

const fake = (id, own, pull) => ({ id, kind: own ? 'readsb' : 'adsb-api', own, intervalMs: 1000, pull });

test('feed snapshot: merged list, a status entry per source, receiver stats only for own sources', async () => {
  const t = Date.now();
  const feed = createFeed({
    area,
    sources: [
      fake('garden', true, async () => ({ aircraft: [at('a', t - 1000, 'garden'), at('far', t, 'garden', { lat: HOME.lat + 2 })], stats: { msgRate: 250 } })),
      fake('adsb.lol', false, async () => ({ aircraft: [at('a', t - 1000, 'adsb.lol'), at('b', t - 1000, 'adsb.lol')] })),
      fake('flaky', false, async () => { throw new Error('503'); }),
    ],
  });
  await feed.refresh();
  const snap = feed.snapshot();
  assert.deepEqual(snap.ac.map((a) => `${a.hex}:${a.src}`).sort(), ['a:garden', 'b:adsb.lol']);
  const [garden, pub, flaky] = snap.sources;
  assert.equal(garden.own, true);
  assert.equal(garden.count, 1); // 'far' is outside the radius
  assert.equal(garden.msgRate, 250);
  assert.equal(garden.coverage.length, 12);
  assert.ok(garden.coverage[0] > 200000); // furthest heard to the north: 'far', beyond the radius
  assert.equal(garden.coverage.filter(Boolean).length, 1);
  assert.equal(garden.error, null);
  assert.ok(garden.at >= t);
  assert.deepEqual(Object.keys(pub).sort(), ['at', 'count', 'error', 'id', 'kind', 'own']);
  assert.equal(pub.count, 2);
  assert.equal(flaky.at, 0);
  assert.equal(flaky.error, '503');
  assert.deepEqual(snap.airports, []);
});

test('the sources before the merge: what each can do, and every plane as each has it', async () => {
  const t = Date.now(), rx = (hex, more) => ({ hex, callsign: null, level: -20, messages: 5, heardAt: t, posAt: t, via: 'adsb_icao', ...more });
  const feed = createFeed({ area, sources: [
    { ...fake('garden', true, async () => ({ aircraft: [at('a', t - 1000, 'garden')], stats: { msgRate: 9 },
      reception: [rx('a'), rx('mute', { posAt: null }), rx('old', { heardAt: t - 70000 })] })), can: { reception: true, stats: true }, whenIdle: 'poll' },
    { ...fake('adsb.lol', false, async () => ({ aircraft: [at('a', t - 6000, 'adsb.lol'), at('b', t, 'adsb.lol')] })), whenIdle: 'pause' },
  ] });
  await feed.refresh();
  const [garden, pub] = feed.sources(t);
  assert.deepEqual(garden.can, { frames: false, reception: true, stats: true });
  assert.deepEqual([garden.heard, garden.unplaced, garden.count, garden.msgRate], [2, 1, 1, 9]);
  assert.deepEqual([pub.heard, pub.unplaced, pub.count, pub.whenIdle], [null, null, 2, 'pause']);
  const planes = Object.fromEntries(feed.compare(t).map((p) => [p.hex, p]));
  assert.deepEqual(Object.keys(planes).sort(), ['a', 'b', 'mute']);
  const { a, b, mute } = planes;
  assert.deepEqual([a.from, a.at.src, a.by.garden.posAt - t, a.by.garden.level, a.by['adsb.lol'].posAt - t, a.by['adsb.lol'].level], ['garden', 'garden', -1000, -20, -6000, null]);
  assert.equal(a.apart, null); // no speed, so the older position cannot be moved on
  assert.deepEqual([b.from, Object.keys(b.by)], ['adsb.lol', ['adsb.lol']]);
  assert.deepEqual([mute.from, mute.at, mute.by.garden.posAt, mute.by.garden.heardAt], [null, null, null, t]);
  // The apps' snapshot says nothing of it.
  assert.ok(!JSON.stringify(feed.snapshot(t)).includes('level') && !feed.snapshot(t).ac.some((a) => a.hex === 'mute'));
});

test('feed loop: starts, polls repeatedly and stops', async () => {
  let n = 0;
  const feed = createFeed({ area, sources: [{ ...fake('x', false, async () => (n++, { aircraft: [] })), intervalMs: 5 }] });
  feed.start();
  await Bun.sleep(40);
  feed.stop();
  const seen = n;
  assert.ok(seen >= 3, `polled ${seen} times`);
  await Bun.sleep(30);
  assert.equal(n, seen);
});

test('API: config and aircraft as JSON, gzip on request, 404 and 405, CORS for listed origins only', async () => {
  const config = validateConfig({ location: HOME, airports: [], blocked: Array.from({ length: 100 }, () => [0, 10, 5]) });
  const app = createApp(config, { corsOrigins: ['https://web.example'], store: openStore(null) });
  const get = (path, headers = {}, method = 'GET') => app.handle(new Request(`http://x${path}`, { method, headers }));

  assert.equal(get('/index.html'), null);
  const cfg = await get('/api/config', { Origin: 'https://web.example' });
  assert.equal(cfg.headers.get('access-control-allow-origin'), 'https://web.example');
  assert.deepEqual((await cfg.json()).location, { ...HOME, eyeHeightM: 1.7 });
  assert.equal((await get('/api/config', { Origin: 'https://evil.example' })).headers.get('access-control-allow-origin'), null);

  const air = await (await get('/api/aircraft')).json();
  assert.deepEqual(air.sources.map((s) => s.id), ['adsb.lol']);
  const src = await (await get('/api/sources')).json();
  assert.deepEqual(src.sources.map((s) => [s.id, s.can.reception, s.heard]), [['adsb.lol', false, null]]);
  assert.deepEqual((await (await get('/api/compare')).json()).planes, []);
  assert.equal((await get('/api/nope')).status, 404);
  assert.equal((await get('/api/aircraft', {}, 'POST')).status, 405);

  const big = await get('/api/config', { 'Accept-Encoding': 'gzip, br' });
  assert.equal(big.headers.get('content-encoding'), 'gzip');
  assert.deepEqual(JSON.parse(gunzipSync(await big.arrayBuffer()).toString()), await (await get('/api/config')).json());
  await app.stop();
});

test('feed loop: a 429 backs off as long as Retry-After says, then polls at the usual interval again', async () => {
  let n = 0;
  const limited = Object.assign(new Error('429'), { status: 429, retryAfterMs: 150 });
  const feed = createFeed({ area, sources: [{ ...fake('x', false, async () => { if (n++ === 0) throw limited; return { aircraft: [] }; }), intervalMs: 5 }] });
  feed.start();
  await Bun.sleep(100);
  assert.equal(n, 1, 'waiting out the Retry-After');
  await Bun.sleep(150);
  feed.stop();
  assert.ok(n >= 3, `polled ${n} times`);
});
