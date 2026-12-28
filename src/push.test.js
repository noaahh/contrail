import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createPush } from './push.js';

const OFFER = { defaults: {}, ranges: {}, choices: {} };
const KEY = Buffer.from([4, ...Array(64).fill(7)]), KEY2 = Buffer.from([4, ...Array(64).fill(8)]);
const ON = (key = KEY) => ({ apns: false, web: true, vapidPublicKey: key.toString('base64url'), alerts: OFFER });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)';

// A browser and a server, played by the test.
function setup({ ua = 'Firefox', answer = 'granted', permission = 'default', ...over } = {}) {
  const w = { sub: null, n: 0, refuse: false, asked: 0, calls: [], devices: new Map(), offline: false, kept: new Map(), seen: [] };
  const pushManager = {
    getSubscription: async () => w.sub,
    subscribe: async ({ userVisibleOnly, applicationServerKey }) => {
      assert.equal(userVisibleOnly, true);
      if (w.refuse) throw new Error('refused');
      const endpoint = `https://push.example/${++w.n}`;
      const sub = { endpoint, options: { applicationServerKey: new Uint8Array(applicationServerKey).buffer }, toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { if (w.sub === sub) w.sub = null; return true; } };
      return w.sub = sub;
    },
  };
  const Notification = { permission, requestPermission: async () => { w.asked++; if (Notification.permission === 'default') Notification.permission = answer; return Notification.permission; } };
  const env = {
    isSecureContext: true, Notification, PushManager: class {}, matchMedia: () => ({ matches: false }),
    navigator: { userAgent: ua, serviceWorker: { ready: Promise.resolve({ pushManager }) } },
    caches: { open: async () => ({ match: async (k) => w.kept.get(k)?.clone(), put: async (k, r) => { w.kept.set(k, r); } }) },
    ...over,
  };
  const fail = (status) => Object.assign(new Error(`status ${status}`), { status });
  const api = {
    deviceUrl: (id) => `/api/devices/${id}`,
    async putDevice(id, body) {
      w.calls.push(body);
      if (w.offline) throw new TypeError('offline');
      const had = w.devices.get(id);
      if (!had && !body.webPush || body.alerts?.minElev > 90) throw fail(400);
      const d = { web: body.webPush ?? had?.web ?? null, alerts: { minElev: 30, ...had?.alerts, ...body.alerts } };
      w.devices.set(id, d);
      return { id, hasWebPush: !!d.web, alerts: d.alerts };
    },
    async deleteDevice(id) { if (w.offline) throw new TypeError('offline'); w.devices.delete(id); },
  };
  w.env = env;
  w.open = () => createPush({ api, env, readyMs: 20, onChange: (s) => w.seen.push(s.state) }); // the app, started again
  w.device = () => [...w.devices.values()][0];
  return w;
}

test('what is not possible is told apart', async () => {
  const state = async (over, config = ON()) => (await setup(over).open().start(config)).state;
  const standalone = (serviceWorker) => ({ navigator: { userAgent: IPHONE, standalone: true, serviceWorker } });
  assert.equal(setup().open().status.state, 'checking');
  assert.equal(await state({}, null), 'server-off', 'an older server');
  assert.equal(await state({}, { apns: true, web: false, vapidPublicKey: null }), 'server-off');
  assert.equal(await state({ isSecureContext: false }), 'insecure');
  assert.equal(await state({ isSecureContext: false, ua: IPHONE }), 'needs-install', 'the first thing to do there');
  assert.equal(await state({ ua: IPHONE }), 'needs-install');
  assert.equal(await state({ navigator: { userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 } }), 'needs-install', 'an iPad');
  assert.equal(await state({ navigator: { userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0, serviceWorker: {} } }), 'off', 'a Mac');
  assert.equal(await state({ ...standalone({}), PushManager: undefined }), 'unsupported', 'before iOS 16.4');
  assert.equal(await state(standalone({})), 'off');
  assert.equal(await state({ ua: IPHONE, matchMedia: () => ({ matches: true }) }), 'off');
  assert.equal(await state({ PushManager: undefined }), 'unsupported');
  assert.equal(await state({ permission: 'denied' }), 'denied');
});

test('on, changed, off, and on again with the same preferences', async () => {
  const w = setup(), p = w.open();
  assert.deepEqual(await p.start(ON()), { state: 'off', permission: 'default', alerts: null, offline: false, offer: OFFER });
  const on = p.enable({ minElev: 45 });
  assert.equal(w.asked, 1, 'asked within the tap, before anything is awaited');
  assert.deepEqual(await on, { state: 'on', permission: 'granted', alerts: { minElev: 45, enabled: true }, offline: false, offer: OFFER });
  assert.deepEqual(w.device().web, { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } });
  assert.equal((await p.setAlerts({ minElev: 60 })).alerts.minElev, 60);
  await assert.rejects(p.setAlerts({ minElev: 95 }), { status: 400 });
  assert.equal(p.status.alerts.minElev, 60);
  assert.equal((await p.disable()).state, 'off');
  assert.deepEqual([w.devices.size, w.sub], [0, null]);
  await p.setAlerts({ leadS: 300 });
  const again = await p.enable();
  assert.deepEqual([again.state, again.alerts.minElev, again.alerts.leadS], ['on', 60, 300]);
  assert.equal(p.status, again);
});

test('no permission, no subscription; and a failure is an error, not a state', async () => {
  const no = setup({ answer: 'denied' }), p = no.open();
  await p.start(ON());
  assert.equal((await p.enable()).state, 'denied');
  assert.equal(no.n, 0);
  const dismissed = setup({ answer: 'default' }), q = dismissed.open();
  await q.start(ON());
  assert.equal((await q.enable()).state, 'off');

  const w = setup(), r = w.open();
  await r.start(ON());
  w.offline = true;
  await assert.rejects(r.enable(), /offline/);
  assert.equal((await r.check()).state, 'off');
  w.offline = false;
  assert.equal((await r.enable()).state, 'on');
  const dev = setup({ navigator: { userAgent: 'Firefox', serviceWorker: { ready: new Promise(() => {}) } } }), d = dev.open();
  await d.start(ON());
  await assert.rejects(d.enable(), /no service worker/);
  const s = setup({ ua: IPHONE }), t = s.open();
  await t.start(ON());
  assert.equal((await t.enable()).state, 'needs-install');
  assert.equal(s.asked, 0);
});

test('at the next start everything still fits: one request, the same subscription', async () => {
  const w = setup(), p = w.open();
  await p.start(ON()); await p.enable();
  w.calls.length = 0;
  assert.equal((await w.open().start(ON())).state, 'on');
  assert.deepEqual([w.calls.length, w.calls[0].webPush, w.n], [1, undefined, 1]);
  w.offline = true;
  const off = w.open();
  assert.deepEqual((({ state, offline }) => [state, offline])(await off.start(ON())), ['on', true], 'offline changes nothing');
  await assert.rejects(off.disable(), /offline/);
  assert.deepEqual([off.status.state, w.devices.size, !!w.sub], ['on', 1, true], 'the server would go on sending, so it is not off');
  const { state, offline, alerts } = await w.open().unreachable();
  assert.deepEqual([state, offline, alerts.minElev], ['checking', true, 30], 'not even the config: what was kept');
  w.offline = false;
  assert.equal((await off.check()).offline, false);
  assert.equal((await off.disable()).state, 'off');
});

test('a subscription the browser changed, the server lost or the push service ended is put right at the next start', async () => {
  const w = setup(), p = w.open();
  await p.start(ON()); await p.enable({ minElev: 50 });
  const again = async (key) => (await w.open().start(ON(key))).state;

  w.sub = null; // ended by the browser, as iOS does without a word
  assert.equal(await again(), 'on');
  assert.equal(w.device().web.endpoint, 'https://push.example/2');
  w.devices.clear(); // a server with a new database
  assert.equal(await again(), 'on');
  assert.deepEqual([w.device().web.endpoint, w.device().alerts.minElev], ['https://push.example/2', 50]);
  w.device().web = null; // answered with 410
  assert.equal(await again(), 'on');
  assert.equal(w.device().web.endpoint, 'https://push.example/3');
  assert.equal(await again(KEY2), 'on'); // a new server key
  assert.equal(w.device().web.endpoint, 'https://push.example/4');
  assert.equal(w.devices.size, 1);

  w.sub = null; w.refuse = true;
  assert.equal(await again(KEY2), 'lapsed');
  w.refuse = false;
  w.env.Notification.permission = 'default';
  assert.equal(await again(KEY2), 'lapsed');
  const q = w.open();
  await q.start(ON(KEY2));
  assert.equal((await q.enable()).alerts.minElev, 50);
});
