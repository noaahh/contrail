import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.js';
import { publicConfig, validateConfig } from './config.js';
import { openStore } from './store.js';
import { createWebPush, encrypt, isPushService, loadVapidKey, parseSubscription } from './web-push.js';

const NOW = 1_800_000_000_000, CONTACT = 'mailto:admin@example.com';
const PASS = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', hex: '4b1805', name: 'Swiss A220', dest: 'New York', startAt: NOW + 200_500, bestAt: NOW + 260_500, endAt: NOW + 320_000, bearing: 90, elevation: 70, startBearing: 180, startElevation: 20, reason: null, timeZone: 'Europe/Zurich', from: 180, sunlit: false };
const raw = (s) => Buffer.from(s, 'base64url');

// A browser: its keys, its subscription at `endpoint`, and what it makes of a message.
function browser(endpoint) {
  const ecdh = createECDH('prime256v1'), auth = randomBytes(16);
  ecdh.generateKeys();
  const keys = { p256dh: ecdh.getPublicKey('base64url'), auth: auth.toString('base64url') };
  const hkdf = (secret, salt, info, n) => Buffer.from(hkdfSync('sha256', secret, salt, info, n));
  return { sub: { endpoint, keys }, open(body) {
    const salt = body.subarray(0, 16), theirs = body.subarray(21, 21 + body[20]), data = body.subarray(21 + body[20]);
    const ikm = hkdf(ecdh.computeSecret(theirs), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), theirs]), 32);
    const d = createDecipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
    d.setAuthTag(data.subarray(-16));
    const text = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
    assert.equal(text.at(-1), 2);
    return JSON.parse(text.subarray(0, -1));
  } };
}
// A push service on localhost. `answers` are used up in order, then everything is taken.
function pushService(...answers) {
  const got = [];
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(req) {
    got.push({ path: new URL(req.url).pathname, method: req.method, headers: req.headers, body: Buffer.from(await req.arrayBuffer()) });
    return answers.shift() ?? new Response(null, { status: 201 });
  } });
  const origin = `http://127.0.0.1:${server.port}`;
  return { got, origin, allow: (url) => url.origin === origin, stop: () => server.stop(true) };
}
function checkVapid(header, publicKey, aud) {
  const [, jwt, k] = header.match(/^vapid t=([^,]+), k=(\S+)$/);
  assert.equal(k, publicKey);
  const p = raw(k), [h, c, sig] = jwt.split('.');
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: p.subarray(1, 33).toString('base64url'), y: p.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, raw(sig)), 'signature');
  assert.deepEqual(JSON.parse(raw(h)), { alg: 'ES256', typ: 'JWT' });
  const claims = JSON.parse(raw(c));
  assert.deepEqual([claims.aud, claims.sub], [aud, CONTACT]);
  return claims;
}

test('encryption gives the example of RFC 8291, section 5', () => {
  const body = encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, { privateKey: raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: raw('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('only https on the known push services', () => {
  const ok = ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://sg2p.notify.windows.com/w/'];
  for (const u of ok) assert.ok(isPushService(new URL(u)), u);
  const { sub } = browser('');
  for (const u of ['http://web.push.apple.com/x', 'https://web.push.apple.com:8443/x', 'https://web.push.apple.com.evil.example/x', 'https://evilpush.apple.com/x', 'https://web.push.apple.com./x', 'https://user@web.push.apple.com/x',
    'https://web.push.apple.com@evil.example/', 'https://evil.example\\@web.push.apple.com/', 'https://evil.example#.push.apple.com', 'https://web.push.apple.com/x#y', 'https://xfcm.googleapis.com/', 'https://storage.googleapis.com/', 'https://127.0.0.1/', 'https://[::1]/', 'https://localhost/', 'file:///etc/passwd', 'x', '', null, 5, `https://web.push.apple.com/${'x'.repeat(2048)}`]) {
    assert.throws(() => parseSubscription({ ...sub, endpoint: u }), { status: 400 }, String(u));
  }
  // Tabs and capitals are gone in what is kept.
  assert.equal(parseSubscription({ ...sub, endpoint: 'HTTPS://WEB.push.apple\t.com/Ab' }).endpoint, 'https://web.push.apple.com/Ab');
});

test('keys of the wrong length or off the curve are refused, without repeating them', () => {
  const { sub } = browser('https://web.push.apple.com/x'), { keys } = sub;
  assert.deepEqual(parseSubscription(sub), { endpoint: sub.endpoint, ...keys });
  const offCurve = Buffer.alloc(65, 1); offCurve[0] = 4;
  for (const k of [undefined, {}, { ...keys, auth: raw(keys.auth).subarray(1).toString('base64url') }, { ...keys, auth: 'x'.repeat(5000) }, { ...keys, auth: 5 },
    { ...keys, p256dh: raw(keys.p256dh).subarray(0, 64).toString('base64url') }, { ...keys, p256dh: offCurve.toString('base64url') }, { ...keys, p256dh: '!' }]) {
    assert.throws(() => parseSubscription({ ...sub, keys: k }), (e) => e.status === 400 && !e.message.includes(keys.auth) && !e.message.includes('push.apple.com'), JSON.stringify(k));
  }
});

test('the key pair is made once, readable by its owner only, and a broken file is not replaced', () => {
  const dir = mkdtempSync(join(tmpdir(), 'contrail-vapid-')), path = join(dir, 'vapid.pem');
  const a = loadVapidKey(dir);
  assert.equal(raw(a.publicKey).length, 65);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(loadVapidKey(dir).publicKey, a.publicKey);
  writeFileSync(path, 'broken');
  assert.throws(() => loadVapidKey(dir));
  assert.equal(readFileSync(path, 'utf8'), 'broken');
});

test('an alert: headers, a token the public key verifies, and words only the browser can read', async () => {
  const s = pushService(), b = browser(`${s.origin}/push/1`), vapid = loadVapidKey(null), log = [];
  const sender = createWebPush({ vapid, contact: CONTACT }, { now: () => NOW, log: (m) => log.push(m) });
  assert.deepEqual(await sender.alert({}, parseSubscription(b.sub, s.allow), PASS, NOW), { ok: true, dead: false, reason: null });
  const [{ path, method, headers: h, body }] = s.got;
  assert.deepEqual([method, path, h.get('content-encoding'), h.get('ttl'), h.get('urgency'), h.get('topic')], ['POST', '/push/1', 'aes128gcm', '200', 'high', '0f8fad5bd9cb469fa16570867728950e']);
  assert.ok(checkVapid(h.get('authorization'), vapid.publicKey, s.origin).exp - NOW / 1000 <= 86400);
  const m = b.open(body);
  assert.deepEqual([m.alert.id, m.alert.hex, m.alert.bestAt], [PASS.id, '4b1805', PASS.bestAt]);
  assert.ok(m.title.includes('Swiss A220') && m.body);
  assert.ok(!body.includes('Swiss'));
  assert.deepEqual(log, []);
  sender.close(); s.stop();
});

test('tried again after a server error, never after a redirect or a refusal; 404 and 410 are dead; no address in the log', async () => {
  const elsewhere = pushService(), status = (n, headers) => new Response('https://secret.example', { status: n, headers });
  const s = pushService(status(503), status(429), status(201), status(307, { location: `${elsewhere.origin}/x` }), status(403), status(404), status(410), status(503, { 'retry-after': '300' }));
  const b = browser(`${s.origin}/secret-path`), log = [], sender = createWebPush({ vapid: loadVapidKey(null), contact: CONTACT }, { now: () => NOW, backoffMs: 5, log: (m) => log.push(m) });
  const send = () => sender.alert({}, parseSubscription(b.sub, s.allow), PASS, NOW);
  assert.equal((await send()).ok, true);
  assert.equal(s.got.length, 3);
  assert.equal(new Set(s.got.map((g) => g.headers.get('topic'))).size, 1);
  assert.deepEqual(await send(), { ok: false, dead: false, reason: '307' });
  assert.equal(elsewhere.got.length, 0);
  assert.deepEqual(await send(), { ok: false, dead: false, reason: '403' });
  assert.deepEqual([(await send()).dead, (await send()).dead], [true, true]);
  assert.equal((await send()).reason, '503', 'asked to come back when it is too late');
  assert.equal(s.got.length, 8);
  s.stop();
  assert.equal((await createWebPush({ vapid: loadVapidKey(null), contact: CONTACT }, { now: () => PASS.startAt - 1000, backoffMs: 600, log: (m) => log.push(m) })
    .alert({}, parseSubscription(b.sub, s.allow), PASS, NOW)).reason, 'no answer');
  assert.ok(log.length && !/secret|127\.0\.0\.1/.test(log.join()), log.join());
  elsewhere.stop();
});

test('end to end: subscribe, watched, one alert, and a dead subscription is removed', async () => {
  const s = pushService(new Response(null, { status: 201 }), new Response(null, { status: 410 })), b = browser(`${s.origin}/push/1`);
  const HOME = { lat: 47.3779, lon: 8.5403, alt: 408 }, M_LAT = 111195;
  let y = -30000, t = Date.now() - 2000, hex = '4b1805';
  const source = { id: 'test', kind: 'adsb-api', own: false, intervalMs: 60000, pull: async () => ({ aircraft: [{ hex, flight: 'SWR8', t: 'BCS3', lat: HOME.lat + y / M_LAT, lon: HOME.lon + 0.013,
    alt_baro: 30000, alt_geom: 30000, gs: 388.77, track: 0, baro_rate: 0, pos_at: t, src: 'test' }] }) };
  const config = validateConfig({ location: HOME, airports: [], elevation: null, lookup: { url: null } });
  const app = createApp(config, { store: openStore(null), sources: [source], webPushOptions: { allowEndpoint: s.allow, backoffMs: 5 } });
  const call = async (method, path, body) => {
    const r = await app.handle(new Request(`http://x${path}`, { method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }));
    return { status: r.status, text: await r.text() };
  };
  const fly = async () => { t += 1000; y += 200; await Bun.sleep(2); await app.feed.refresh(); app.alerts.tick(Date.now()); await app.alerts.idle(); };
  const { push } = JSON.parse((await call('GET', '/api/config')).text);
  assert.deepEqual([push.apns, push.web, raw(push.vapidPublicKey).length], [false, true, 65]);

  assert.equal(app.alerts.watching(), false);
  const made = await call('PUT', '/api/devices/browser-1', { webPush: b.sub, alerts: { enabled: true, quietHours: null } });
  assert.equal(made.status, 200, made.text);
  assert.ok(!made.text.includes(s.origin) && !made.text.includes(b.sub.keys.auth) && !made.text.includes(b.sub.keys.p256dh));
  assert.deepEqual([JSON.parse(made.text).hasWebPush, JSON.parse(made.text).environment], [true, null]);
  assert.equal(app.alerts.watching(), true);
  for (let i = 0; i < 4; i++) await fly();
  assert.equal(s.got.length, 1);
  assert.equal(b.open(s.got[0].body).alert.hex, '4b1805');
  checkVapid(s.got[0].headers.get('authorization'), push.vapidPublicKey, s.origin);

  hex = 'abcdef'; y = -30000;
  for (let i = 0; i < 3; i++) await fly();
  assert.equal(s.got.length, 2);
  assert.equal(app.alerts.watching(), false);
  assert.equal(JSON.parse((await call('PUT', '/api/devices/browser-1', { alerts: { minElev: 40 } })).text).hasWebPush, false);
  await app.stop(); s.stop();
});

test('switched off in the config: no key, no sender', async () => {
  const app = createApp(validateConfig({ webPush: null, airports: [] }), { store: openStore(null), sources: [] });
  assert.deepEqual((await (await app.handle(new Request('http://x/api/config'))).json()).push, { apns: false, web: false, vapidPublicKey: null, alerts: publicConfig(validateConfig({})).push.alerts });
  await app.stop();
});
