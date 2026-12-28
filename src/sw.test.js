import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
  .replace('self.__VERSION__', '"v"').replace('self.__SHELL__', '[]').replace('self.__NAME__', '"Name"');

function worker({ windows = [], kept = null } = {}) {
  const on = {}, w = { shown: [], opened: [], puts: [], fetched: [] };
  const self = {
    addEventListener: (type, fn) => { on[type] = fn; },
    registration: { showNotification: async (title, o) => { w.shown.push({ title, ...o }); }, pushManager: { subscribe: async (o) => { w.key = [...o.applicationServerKey]; return { toJSON: () => ({ endpoint: 'new', keys: {} }) }; } } },
    clients: { matchAll: async () => windows, openWindow: async (url) => { w.opened.push(url); } },
  };
  const caches = { open: async () => ({ match: async () => kept && Response.json(kept), put: async (k, r) => { w.puts.push([k, await r.json()]); } }) };
  new Function('self', 'caches', 'fetch', 'location', source)(self, caches, async (url, init) => { w.fetched.push([url, JSON.parse(init.body)]); return new Response(null); }, { origin: 'http://x' });
  w.fire = async (type, event) => { let p; on[type]({ waitUntil: (x) => { p = x; }, ...event }); assert.ok(p, 'waitUntil'); await p; };
  return w;
}
const window_ = (more) => ({ said: [], async focus() { this.front = true; }, postMessage(m) { this.said.push(m); }, ...more });
const PASS = { id: 'p1', hex: '4b1805', startAt: 5 };
const click = (alert) => ({ notification: { close() {}, data: { alert } } });

test('every push shows a notification, readable or not', async () => {
  const w = worker();
  await w.fire('push', { data: { json: () => ({ title: 'T', body: 'B', alert: PASS }) } });
  await w.fire('push', { data: { json: () => { throw new Error('junk'); } } });
  await w.fire('push', { data: null });
  await w.fire('push', { data: { json: () => null } });
  assert.deepEqual(w.shown[0], { title: 'T', body: 'B', icon: '/icon-192.png', tag: 'p1', timestamp: 5, data: { alert: PASS } });
  assert.deepEqual(w.shown.slice(1).map((n) => [n.title, n.data.alert]), Array(3).fill(['Name', null]));
});

test('a tap goes to the open app, in front if there are several, or opens it', async () => {
  const back = window_(), front = window_({ focused: true });
  const w = worker({ windows: [back, front] });
  await w.fire('notificationclick', click(PASS));
  assert.deepEqual([front.front, front.said, back.said, w.opened], [true, [{ type: 'alert', id: 'p1' }], [], []]);
  assert.deepEqual(w.puts, [['/push-alert', PASS]], 'kept for the app');
  const none = worker();
  await none.fire('notificationclick', click(PASS));
  await none.fire('notificationclick', click(null));
  assert.deepEqual(none.opened, ['/?alert=p1', '/']);
  const stuck = worker({ windows: [window_({ focus: async () => { throw new Error('no'); } })] });
  await stuck.fire('notificationclick', click(PASS));
  assert.deepEqual(stuck.opened, ['/?alert=p1']);
});

test('a replaced subscription goes to the server, unless alerts are off', async () => {
  const kept = { id: 'd', on: true, key: [4, 1], url: '/api/devices/d', alerts: { minElev: 40 }, endpoint: 'old' };
  const w = worker({ kept });
  await w.fire('pushsubscriptionchange', {});
  assert.deepEqual(w.key, [4, 1]);
  assert.deepEqual(w.fetched, [['/api/devices/d', { webPush: { endpoint: 'new', keys: {} }, alerts: { minElev: 40 } }]]);
  assert.deepEqual(w.puts, [['/push-device', { ...kept, endpoint: 'new' }]]);
  const off = worker({ kept: { ...kept, on: false } });
  await off.fire('pushsubscriptionchange', {});
  assert.equal(off.fetched.length, 0);
});
