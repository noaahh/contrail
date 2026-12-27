// Apple's push service, spoken directly: HTTP/2 with a signed token, no library and no service in
// between. Knows how to deliver the alerts of server/alerts.js, not who gets one or when.
// Off unless config.json has `apns`. Push tokens never reach a log or an error message.
import { createPrivateKey, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http2 from 'node:http2';
import { alertView, passWords } from './alert-copy.js';
import { createDelivery, retryAfterMs, signJwt } from './deliver.js';

const HOSTS = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };
const JWT_MS = 45 * 60000; // Apple takes a token for an hour and does not want a new one within 20 minutes
const REQUEST_MS = 10000, IDLE_MS = 10 * 60000;
const END_GRACE_MS = 15 * 60000; // an ended Live Activity may still be told so for this long

// The Swift type of the phone's Live Activity attributes.
export const ATTRIBUTES_TYPE = 'PassActivityAttributes';

// The .p8 key from the Apple developer account. Throws when it is not a P-256 private key.
export function readApnsKey(path) {
  const key = createPrivateKey(readFileSync(path, 'utf8'));
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('not a P-256 private key');
  return key;
}

export const providerToken = ({ key, keyId, teamId }, now) => signJwt({ kid: keyId }, { iss: teamId, iat: Math.floor(now / 1000) }, key);

const seconds = (ms) => Math.floor(ms / 1000);
// What the lock screen shows and counts down to. Times are epoch ms as plain numbers.
const contentState = (p, ended = null) => ({
  startAt: p.startAt, bestAt: p.bestAt, endAt: p.endAt, bearing: p.bearing, elevation: p.elevation, from: p.from, ended,
});

// What stays the same for the whole activity. id is what the phone sends its update token back under.
const attributesOf = ({ id, hex, name, callsign, type, registration, aircraft, airline, dest, origin, destination, originCity, destinationCity }) =>
  ({ id, hex, name, callsign, type, registration, aircraft, airline, dest, origin, destination, originCity, destinationCity });

// apns: config.apns with its key. hosts, backoffMs, requestMs: for tests.
export function createApns(apns, { hosts = HOSTS, backoffMs, requestMs = REQUEST_MS, now = Date.now, log } = {}) {
  const sessions = new Map(); // environment -> open HTTP/2 session
  const delivery = createDelivery({ backoffMs, now, log });
  let jwt = null;

  const bearer = () => {
    if (!jwt || now() - jwt.at > JWT_MS) jwt = { at: now(), value: providerToken(apns, now()) };
    return jwt.value;
  };

  function session(environment) {
    let s = sessions.get(environment);
    if (s && !s.closed && !s.destroyed) return s;
    s = http2.connect(hosts[environment]);
    const forget = () => { if (sessions.get(environment) === s) sessions.delete(environment); };
    s.on('error', forget); // the requests on it fail on their own
    s.on('close', forget);
    s.on('goaway', () => { forget(); s.close(); });
    s.setTimeout(IDLE_MS, () => s.close());
    sessions.set(environment, s);
    return s;
  }

  // One request -> { status, reason, dead, retryAfterMs }. Rejects when the connection fails.
  function post(environment, token, headers, body) {
    return new Promise((resolve, reject) => {
      const s = session(environment);
      const fail = () => { clearTimeout(timer); s.destroy(); reject(new Error('no answer')); };
      const timer = setTimeout(fail, requestMs);
      const req = s.request({ ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${bearer()}`, ...headers });
      let status = 0, retryAfter = 0, text = '';
      req.setEncoding('utf8');
      req.on('response', (h) => { status = h[':status']; retryAfter = retryAfterMs(h['retry-after']); });
      req.on('data', (d) => { text += d; });
      req.on('error', fail);
      req.on('close', () => { if (!status) fail(); });
      req.on('end', () => {
        if (!status) return;
        clearTimeout(timer);
        let reason = null;
        try { reason = JSON.parse(text).reason ?? null; } catch {}
        resolve({ status, reason, retryAfterMs: retryAfter, dead: status === 410 || reason === 'BadDeviceToken' });
      });
      req.end(body);
    });
  }

  function deliver({ environment, token }, { type, topic, payload, expiresAt, collapseId }) {
    const headers = {
      'apns-id': randomUUID(), // the same for every try, and so is the collapse id: a repeat replaces, never doubles
      'apns-push-type': type, 'apns-topic': topic, 'apns-priority': '10', 'apns-expiration': String(seconds(expiresAt)),
      ...(collapseId && { 'apns-collapse-id': collapseId }), 'content-type': 'application/json',
    };
    const body = JSON.stringify(payload);
    let renewed = false;
    return delivery.deliver(`apns: ${type}`, expiresAt, async () => {
      const r = await post(environment, token, headers, body);
      if (r.reason !== 'ExpiredProviderToken' || renewed) return r;
      renewed = true; jwt = null;
      return post(environment, token, headers, body);
    });
  }

  const activity = `${apns.bundleId}.push-type.liveactivity`;
  // pass: server/alerts.js passOf(). device: { environment }. t: epoch ms. Each resolves { ok, dead, reason } (server/deliver.js).
  return {
    alert: (device, token, pass, t) => deliver({ environment: device.environment, token }, {
      type: 'alert', topic: apns.bundleId, expiresAt: pass.startAt, collapseId: pass.id,
      payload: { aps: { alert: passWords(pass, t), sound: 'default' }, pass: alertView(pass) },
    }),
    // The alert above makes the sound; Apple wants words with a start as well.
    startActivity: (device, token, pass, t) => deliver({ environment: device.environment, token }, {
      type: 'liveactivity', topic: activity, expiresAt: pass.startAt,
      payload: { aps: {
        timestamp: seconds(t), event: 'start', 'content-state': contentState(pass),
        'attributes-type': ATTRIBUTES_TYPE, attributes: attributesOf(pass), 'input-push-token': 1,
        alert: passWords(pass, t), 'stale-date': seconds(pass.endAt),
      } },
    }),
    updateActivity: (device, token, pass, t) => deliver({ environment: device.environment, token }, {
      type: 'liveactivity', topic: activity, expiresAt: pass.endAt,
      payload: { aps: { timestamp: seconds(t), event: 'update', 'content-state': contentState(pass), 'stale-date': seconds(pass.endAt) } },
    }),
    // ended: 'over' (the window has passed) or 'lost' (it turned away or is no longer heard).
    endActivity: (device, token, pass, ended, t) => deliver({ environment: device.environment, token }, {
      type: 'liveactivity', topic: activity, expiresAt: Math.max(pass.endAt, t) + END_GRACE_MS,
      payload: { aps: { timestamp: seconds(t), event: 'end', 'content-state': contentState(pass, ended), 'dismissal-date': seconds(t) } },
    }),
    close() {
      delivery.close();
      for (const s of sessions.values()) s.destroy();
      sessions.clear();
    },
  };
}
