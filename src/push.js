// Alerts for planes over home as web push to this browser: what is possible here, and turning them
// on, off and changing them. Which planes, and when, is up to the server (server/alerts.js); the
// service worker shows them (src/sw.js). No UI: that reads `push` from the store.
import { newId } from '../core/sightings.js';
import { deleteDevice, deviceUrl, putDevice } from './api.js';
import { store } from './store.js';

// This device as registered, kept where the service worker can read it too (it has no localStorage):
// { id, on, alerts, endpoint, key, url }.
export const CACHE = 'push', RECORD = '/push-device';
const READY_MS = 10000;

const bytes = (s) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
export const isIos = (nav) => /iPhone|iPad|iPod/.test(nav?.userAgent) || (nav?.platform === 'MacIntel' && nav.maxTouchPoints > 1); // an iPad says it is a Mac
const isInstalled = (env) => env.navigator.standalone === true || !!env.matchMedia?.('(display-mode: standalone)').matches;

// A status is { state, permission, alerts, offline, offer }.
// state: 'checking'      not known yet
//        'server-off'    this server sends no web push
//        'needs-install' iPhone and iPad: only the app on the home screen can
//        'insecure'      the page is not on HTTPS (or localhost), browsers want that
//        'unsupported'   this browser can't
//        'denied'        notifications are blocked; only the browser's settings can change that
//        'off' | 'on'
//        'lapsed'        was on, but the browser ended it and it could not be renewed: enable() again
// permission: Notification.permission, or null. alerts: the preferences as the server keeps them
// (server/devices.js), null before the first enable(). offline: the server did not answer just now, so
// nothing can be changed. offer: what the server allows, { defaults, ranges, choices }.
// api: { putDevice, deleteDevice, deviceUrl }. env: window, or a stand-in for tests.
export function createPush({ api, env = globalThis, onChange = () => {}, readyMs = READY_MS }) {
  const nav = env.navigator;
  let server = null, offline = false, status = { state: 'checking', permission: null, alerts: null, offline: false, offer: null }, last = Promise.resolve();
  const queue = (fn) => (last = last.then(fn, fn)); // one at a time
  const permission = () => env.Notification?.permission ?? null;

  function blocked() {
    if (!server) return 'checking';
    if (!server.web) return 'server-off';
    if (isIos(nav) && !isInstalled(env)) return 'needs-install';
    if (!env.isSecureContext) return 'insecure';
    if (!nav.serviceWorker || !env.PushManager || !env.Notification) return 'unsupported';
    return permission() === 'denied' ? 'denied' : null;
  }
  const load = async () => { try { return await (await (await env.caches.open(CACHE)).match(RECORD))?.json() ?? null; } catch { return null; } };
  const save = async (r) => { await (await env.caches.open(CACHE)).put(RECORD, new Response(JSON.stringify(r))); return r; };
  function set(state, kept) {
    status = { state, permission: permission(), alerts: kept?.alerts ?? null, offline, offer: server?.alerts ?? null };
    onChange(status);
    return status;
  }

  // `ready` never settles without a service worker (the dev server has none).
  const worker = () => Promise.race([nav.serviceWorker.ready,
    new Promise((_, reject) => { setTimeout(() => reject(new Error('no service worker')), readyMs); })]);
  function sameKey(sub) {
    const has = sub.options?.applicationServerKey, want = bytes(server.vapidPublicKey);
    return !has || new Uint8Array(has).join() === want.join();
  }
  async function subscribe(reg) {
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub)) { await sub.unsubscribe(); sub = null; } // the server has a new key
    return sub ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(server.vapidPublicKey) });
  }
  async function register(sub, kept, alerts) {
    const { endpoint, keys } = sub.toJSON(), id = kept?.id ?? newId();
    const d = await api.putDevice(id, { webPush: { endpoint, keys }, alerts: { ...alerts, enabled: true } });
    return set('on', await save({ id, on: true, alerts: d.alerts, endpoint, key: [...bytes(server.vapidPublicKey)], url: api.deviceUrl(id) }));
  }

  // Compares notes with the server. Browsers may end or change a subscription at any time, and
  // iOS tells nobody, so this runs whenever the app starts.
  async function check() {
    offline = false;
    const why = blocked(), kept = await load();
    if (why) return set(why, kept);
    if (!kept?.on) return set('off', kept);
    let sub = null;
    try {
      if (permission() !== 'granted') return set('lapsed', kept);
      const reg = await worker();
      sub = await reg.pushManager.getSubscription();
      const same = sub?.endpoint === kept.endpoint && sameKey(sub);
      if (same) {
        const known = await api.putDevice(kept.id, { alerts: kept.alerts }).catch((e) => { if (e.status !== 400) throw e; return null; }); // 400: not registered there
        if (known?.hasWebPush) return set('on', await save({ ...kept, alerts: known.alerts }));
        if (known) { await sub.unsubscribe(); sub = null; } // the push service said it is dead: a new one
      }
      sub = await subscribe(reg);
      return await register(sub, kept, kept.alerts);
    } catch (e) {
      console.warn('alerts:', e.message);
      offline = !e.status && e.name !== 'NotAllowedError' && !!sub;
      return set(sub && !(e.status >= 400 && e.status < 500) ? 'on' : 'lapsed', kept); // no answer from the server: it still has the last one, or gets this at the next start
    }
  }

  return {
    get status() { return status; },
    // config: `push` of GET /api/config, undefined from an older server.
    start(config) { server = config ?? { web: false }; return queue(check); },
    // Before the server has answered at all: what was kept, with `offline`.
    unreachable: () => queue(async () => { if (server) return status; offline = true; return set('checking', await load()); }),
    check: () => queue(check),
    // Turns alerts on, asking for permission first: call it straight from a tap, browsers insist.
    // Resolves the new status ('denied' or 'off' when the answer was no), rejects when it failed.
    async enable(alerts = {}) {
      if (blocked()) return queue(check);
      const answer = permission() === 'granted' ? 'granted' : env.Notification.requestPermission();
      return queue(async () => {
        if (await answer !== 'granted') return check();
        const kept = await load();
        return register(await subscribe(await worker()), kept, { ...kept?.alerts, ...alerts });
      });
    },
    // Off on the server, then here; the preferences stay for the next time. Rejects when the server
    // does not answer: it would go on sending.
    disable: () => queue(async () => {
      const kept = await load();
      if (!kept?.on) return check();
      await api.deleteDevice(kept.id);
      await save({ ...kept, on: false });
      try { await (await (await worker()).pushManager.getSubscription())?.unsubscribe(); } catch (e) { console.warn('alerts:', e.message); }
      return check();
    }),
    // Changes some preferences: { minElev, leadS, quietHours, types, maxPerHour }. Rejects when the
    // server refuses them. While off they are only kept, for enable().
    setAlerts: (patch) => queue(async () => {
      const kept = await load();
      if (!kept?.on) { await save({ id: newId(), on: false, ...kept, alerts: { ...kept?.alerts, ...patch } }); return check(); }
      const d = await api.putDevice(kept.id, { alerts: patch });
      return set(status.state, await save({ ...kept, alerts: d.alerts }));
    }),
  };
}

export const push = createPush({ api: { putDevice, deleteDevice, deviceUrl }, onChange: (status) => store.set({ push: status }) });
