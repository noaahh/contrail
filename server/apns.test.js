import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { once } from 'node:events';
import http2 from 'node:http2';
import { alertView } from './alert-copy.js';
import { ATTRIBUTES_TYPE, createApns, providerToken } from './apns.js';
import { createApp } from './app.js';
import { validateConfig } from './config.js';
import { openStore } from './store.js';

const { publicKey, privateKey: key } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const APNS = { key, keyId: 'ABCDE12345', teamId: 'TEAM123456', bundleId: 'ch.example.contrail' };
const TOKEN = 'ab'.repeat(32), START = 'cd'.repeat(40), ACT = 'ef'.repeat(40);
const PHONE = { environment: 'sandbox' };
const NOW = 1_800_000_000_000;
const PASS = {
  id: 'pass-1', hex: '4b1805', name: 'Swiss A220', callsign: 'SWR8', type: 'BCS3', registration: 'HB-JCA', aircraft: null, airline: 'Swiss', dest: 'New York',
  origin: 'ZRH', destination: 'JFK', originCity: 'Zurich', destinationCity: 'New York',
  startAt: NOW + 200_000, bestAt: NOW + 260_000, endAt: NOW + 320_500, bearing: 90, elevation: 70, startBearing: 180, startElevation: 20, reason: null, timeZone: 'Europe/Zurich', from: 180, dist: 9000, alt: 9100, sunlit: false,
};

// Apple, played on localhost. `answers` are used up in order, then everything is accepted.
// An answer is { status, reason, headers }, or 'drop' to cut the connection.
async function fakeApns(...answers) {
  const got = [], sessions = new Set(), server = http2.createServer();
  server.on('session', (s) => { sessions.add(s); s.on('error', () => {}); });
  server.on('stream', (stream, headers) => {
    let text = '';
    stream.setEncoding('utf8');
    stream.on('error', () => {});
    stream.on('data', (d) => { text += d; });
    stream.on('end', () => {
      got.push({ headers, body: JSON.parse(text) });
      const a = answers.shift() ?? { status: 200 };
      if (a === 'drop') return stream.session.destroy();
      if (a === 'hang') return;
      stream.respond({ ':status': a.status, ...a.headers });
      stream.end(a.reason ? JSON.stringify({ reason: a.reason }) : '');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  return { got, sessions, hosts: { sandbox: url, production: 'http://127.0.0.1:1' }, stop() { for (const s of sessions) s.destroy(); server.close(); } };
}
const client = (apple, opts = {}) => {
  const log = [];
  return { log, ...createApns(APNS, { hosts: apple.hosts, backoffMs: 5, requestMs: 1000, now: () => NOW, log: (m) => log.push(m), ...opts }) };
};
function claims(jwt) {
  const [head, body, sig] = jwt.split('.');
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')), 'signature');
  return [head, body].map((p) => JSON.parse(Buffer.from(p, 'base64url')));
}

test('the provider token is an ES256 JWT that the public key verifies', () => {
  assert.deepEqual(claims(providerToken(APNS, NOW + 999)), [{ alg: 'ES256', kid: 'ABCDE12345' }, { iss: 'TEAM123456', iat: NOW / 1000 }]);
});

test('an alert: headers, payload, and one connection and token for several', async () => {
  const apple = await fakeApns(), c = client(apple);
  assert.deepEqual(await c.alert(PHONE, TOKEN, PASS, NOW), { ok: true, dead: false, reason: null });
  await c.alert(PHONE, TOKEN, PASS, NOW);
  const [{ headers: h, body }, second] = apple.got;
  assert.deepEqual([h[':method'], h[':path'], h['apns-push-type'], h['apns-topic'], h['apns-priority'], h['apns-expiration'], h['apns-collapse-id']],
    ['POST', `/3/device/${TOKEN}`, 'alert', APNS.bundleId, '10', String(PASS.startAt / 1000), 'pass-1']);
  claims(h.authorization.replace(/^bearer /, ''));
  assert.deepEqual(body.pass, alertView(PASS));
  assert.equal(body.aps.sound, 'default');
  assert.ok(body.aps.alert.title && body.aps.alert.body);
  assert.equal(second.headers.authorization, h.authorization);
  assert.equal(apple.sessions.size, 1);
  c.close(); apple.stop();
});

test('a Live Activity: start, update and end', async () => {
  const apple = await fakeApns(), c = client(apple);
  await c.startActivity(PHONE, START, PASS, NOW);
  await c.updateActivity(PHONE, ACT, PASS, NOW + 1000);
  await c.endActivity(PHONE, ACT, PASS, 'lost', NOW + 2000);
  const [start, update, end] = apple.got.map((g) => g.body.aps);
  const state = { startAt: PASS.startAt, bestAt: PASS.bestAt, endAt: PASS.endAt, bearing: 90, elevation: 70, from: 180, ended: null };
  for (const g of apple.got) assert.deepEqual([g.headers['apns-push-type'], g.headers['apns-topic']], ['liveactivity', `${APNS.bundleId}.push-type.liveactivity`]);
  const { alert, attributes, ...rest } = start;
  assert.deepEqual(rest, { timestamp: NOW / 1000, event: 'start', 'content-state': state, 'attributes-type': ATTRIBUTES_TYPE, 'input-push-token': 1, 'stale-date': Math.floor(PASS.endAt / 1000) });
  assert.ok(alert.title && alert.body);
  assert.deepEqual([attributes.id, attributes.callsign, attributes.destinationCity], ['pass-1', 'SWR8', 'New York']);
  assert.deepEqual(update, { timestamp: NOW / 1000 + 1, event: 'update', 'content-state': state, 'stale-date': Math.floor(PASS.endAt / 1000) });
  assert.deepEqual(end, { timestamp: NOW / 1000 + 2, event: 'end', 'content-state': { ...state, ended: 'lost' }, 'dismissal-date': NOW / 1000 + 2 });
  // Apple takes 4 KB.
  for (const g of apple.got) assert.ok(JSON.stringify(g.body).length < 4096);
  c.close(); apple.stop();
});

test('server errors, too many requests, a cut connection and silence are tried again, as the same notification', async () => {
  const apple = await fakeApns({ status: 503, reason: 'ServiceUnavailable' }, { status: 429, reason: 'TooManyRequests' }, 'drop', 'hang'), c = client(apple, { requestMs: 100 });
  assert.equal((await c.alert(PHONE, TOKEN, PASS, NOW)).ok, true);
  assert.equal(apple.got.length, 5);
  assert.equal(new Set(apple.got.map((g) => g.headers['apns-id'])).size, 1);
  c.close(); apple.stop();
});

test('not tried again once the alert would come too late, nor sooner than Retry-After', async () => {
  const apple = await fakeApns({ status: 503, headers: { 'retry-after': '300' } }), c = client(apple);
  assert.deepEqual(await c.alert(PHONE, TOKEN, PASS, NOW), { ok: false, dead: false, reason: '503' });
  assert.equal(apple.got.length, 1);
  assert.equal((await client(apple, { now: () => PASS.startAt }).alert(PHONE, TOKEN, PASS, PASS.startAt)).reason, 'expired');
  assert.equal(apple.got.length, 1);
  c.close(); apple.stop();
});

test('a dead token is reported, a refusal is not repeated, an expired provider token is renewed once, and no log holds a token', async () => {
  const apple = await fakeApns(
    { status: 410, reason: 'Unregistered' }, { status: 400, reason: 'BadDeviceToken' }, { status: 400, reason: 'BadTopic' },
    { status: 403, reason: 'ExpiredProviderToken' }, { status: 200 }, { status: 403, reason: 'ExpiredProviderToken' }, { status: 403, reason: 'ExpiredProviderToken' });
  const c = client(apple), send = () => c.alert(PHONE, TOKEN, PASS, NOW);
  assert.deepEqual(await send(), { ok: false, dead: true, reason: 'Unregistered' });
  assert.deepEqual(await send(), { ok: false, dead: true, reason: 'BadDeviceToken' });
  assert.deepEqual(await send(), { ok: false, dead: false, reason: 'BadTopic' });
  assert.equal(apple.got.length, 3);
  assert.equal((await send()).ok, true);
  assert.deepEqual(await send(), { ok: false, dead: false, reason: 'ExpiredProviderToken' });
  assert.equal(apple.got.length, 7);
  assert.equal(c.log.length, 2);
  assert.ok(!c.log.join().includes(TOKEN));
  c.close(); apple.stop();
});

test('closing gives up a retry that is waiting', async () => {
  const apple = await fakeApns({ status: 503 }), c = client(apple, { backoffMs: 60000 });
  const sending = c.alert(PHONE, TOKEN, PASS, NOW);
  while (!apple.got.length) await Bun.sleep(5);
  await Bun.sleep(20);
  c.close();
  assert.equal((await sending).reason, 'closed');
  apple.stop();
});

// The whole way: a phone registers, a plane comes, the pushes arrive at "Apple".
const HOME = { lat: 47.3779, lon: 8.5403, alt: 408 }, M_LAT = 111195;
function server(apple, config = { apns: { ...APNS, keyFile: '/unused' } }) {
  let y = -30000, t = Date.now() - 2000; // metres north of home, flying north at 200 m/s, passing 1 km east
  const plane = () => ({ hex: '4b1805', flight: 'SWR8', t: 'BCS3', r: 'HB-JCA', lat: HOME.lat + y / M_LAT, lon: HOME.lon + 1000 / (M_LAT * Math.cos(HOME.lat * Math.PI / 180)),
    alt_baro: 30000, alt_geom: 30000, gs: 388.77, track: 0, baro_rate: 0, pos_at: t, src: 'test' });
  const source = { id: 'test', kind: 'adsb-api', own: false, intervalMs: 60000, pull: async () => ({ aircraft: [plane()] }) };
  const valid = validateConfig({ location: HOME, airports: [], elevation: null, lookup: { url: null }, ...config && { apns: config.apns && { keyFile: 'x', keyId: APNS.keyId, teamId: APNS.teamId, bundleId: APNS.bundleId } } });
  if (valid.apns) valid.apns.key = key;
  const app = createApp(valid, { store: openStore(null), sources: [source], apnsOptions: { hosts: apple?.hosts, backoffMs: 5 } });
  const call = async (method, path, body) => {
    const r = await app.handle(new Request(`http://x${path}`, { method, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }));
    return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
  };
  // The next fix, a second later, and what the server makes of it.
  const fly = async () => { t += 1000; y += 200; await Bun.sleep(2); await app.feed.refresh(); app.alerts.tick(Date.now()); await app.alerts.idle(); };
  return { app, call, fly };
}

test('end to end: register, one alert and one Live Activity, its token, its end, and a phone that is gone', async () => {
  const apple = await fakeApns(), { app, call, fly } = server(apple);
  assert.equal((await call('GET', '/api/config')).body.push.apns, true);
  const made = await call('PUT', '/api/devices/phone-0001', { deviceToken: TOKEN, pushToStartToken: START, environment: 'sandbox', alerts: { enabled: true, minElev: 60, quietHours: null } });
  assert.equal(made.status, 200);
  assert.deepEqual([made.body.hasDeviceToken, made.body.hasPushToStartToken, made.body.alerts.enabled], [true, true, true]);
  assert.ok(!JSON.stringify(made.body).includes(TOKEN) && !JSON.stringify(made.body).includes(START));
  assert.equal((await call('PUT', '/api/devices/phone-0001', { deviceToken: 'nope' })).status, 400);

  await fly();
  assert.equal(apple.got.length, 0, 'one fix does not say whether it turns');
  await fly();
  await fly();
  assert.deepEqual(apple.got.map((g) => g.headers[':path']).sort(), [`/3/device/${TOKEN}`, `/3/device/${START}`]);
  const { pass } = apple.got.find((g) => g.headers['apns-push-type'] === 'alert').body;
  const { attributes } = apple.got.find((g) => g.headers['apns-push-type'] === 'liveactivity').body.aps;
  assert.equal(pass.id, attributes.id);
  assert.ok(Math.abs(pass.bestAt - Date.now() - 147000) < 5000, `best in ${(pass.bestAt - Date.now()) / 1000} s`);
  assert.ok(pass.elevation > 80 && pass.startAt < pass.bestAt && pass.bestAt < pass.endAt);

  const asked = await call('GET', `/api/alerts/${pass.id}`);
  assert.deepEqual([asked.status, asked.body], [200, pass], 'the pass of the alert, by its id alone');
  assert.equal((await call('GET', '/api/alerts/unknown')).status, 404);

  assert.equal((await call('PUT', '/api/devices/phone-0001/activities/unknown', { token: ACT })).status, 404);
  assert.equal((await call('PUT', `/api/devices/phone-0001/activities/${pass.id}`, { token: ACT })).status, 204);
  await fly();
  assert.equal(apple.got.length, 2, 'nothing new to say');
  app.alerts.tick(pass.endAt + 1);
  await app.alerts.idle();
  assert.equal(apple.got.length, 3);
  assert.deepEqual([apple.got[2].headers[':path'], apple.got[2].body.aps.event, apple.got[2].body.aps['content-state'].ended], [`/3/device/${ACT}`, 'end', 'over']);

  assert.equal(app.alerts.watching(), true);
  assert.equal((await call('DELETE', '/api/devices/phone-0001')).status, 204);
  assert.equal(app.alerts.watching(), false);
  assert.equal((await call('GET', `/api/alerts/${pass.id}`)).status, 200, 'still opens');
  await app.stop(); apple.stop();
});

test('without a key: no alerts, no reason to watch, and the passes are still there', async () => {
  const { app, call, fly } = server(null, null);
  assert.equal((await call('GET', '/api/config')).body.push.apns, false);
  assert.equal((await call('PUT', '/api/devices/phone-0001', { deviceToken: TOKEN, environment: 'sandbox', alerts: { enabled: true } })).status, 200);
  assert.equal(app.alerts.watching(), false);
  await fly();
  const { status, body } = await call('GET', '/api/passes');
  assert.equal(status, 200);
  assert.ok(Math.abs(body.now - Date.now()) < 2000);
  assert.equal(body.horizon, 'none');
  const [p] = body.passes;
  assert.deepEqual([p.hex, p.callsign, p.type, p.turning], ['4b1805', 'SWR8', 'BCS3', false]);
  assert.ok(p.window.start < p.window.best && p.window.best < p.window.end && p.window.elevation > 80);
  await app.stop();
});
