// Web Push, for the web app installed on a phone or open in a browser: the message is encrypted for
// that browser (RFC 8291) and posted to the push service the browser named, signed with the
// server's own key (VAPID, RFC 8292). Needs no account anywhere. Knows how to deliver the alerts of
// server/alerts.js, not who gets one or when. Endpoints and keys never reach a log or an error.
import { createCipheriv, createECDH, createPrivateKey, createPublicKey, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { alertView, passWords } from './alert-copy.js';
import { createDelivery, retryAfterMs, signJwt } from './deliver.js';

const CURVE = 'prime256v1', RECORD = 4096;
const JWT_MS = 12 * 3600000; // at most a day
const REQUEST_MS = 10000;

// --- the browser's subscription ---
// The server posts to an address a client gives it, so only the push services browsers use: Chrome,
// Firefox, Safari and Edge. The parsed host is compared, never the text.
const HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export const isPushService = (url) => url.protocol === 'https:' && !url.port && HOSTS.some((re) => re.test(url.hostname));

export const bad = (message) => Object.assign(new Error(message), { status: 400 });
function bytes(v, length, what) {
  const b = typeof v === 'string' && /^[\w-]{1,100}={0,2}$/.test(v) ? Buffer.from(v, 'base64url') : null;
  if (b?.length !== length) throw bad(`${what} is not valid`);
  return b;
}
// { endpoint, keys: { p256dh, auth } }, as PushSubscription.toJSON() gives it. Throws { status: 400 }.
// allow: for tests.
export function parseSubscription(v, allow = isPushService) {
  const { endpoint, keys } = v ?? {};
  let url;
  try { url = new URL(typeof endpoint === 'string' && endpoint.length <= 2048 ? endpoint : ''); } catch { throw bad('webPush.endpoint is not valid'); }
  if (url.username || url.password || url.hash || !allow(url)) throw bad('webPush.endpoint is not a known push service');
  const p256dh = bytes(keys?.p256dh, 65, 'webPush.keys.p256dh'), auth = bytes(keys?.auth, 16, 'webPush.keys.auth');
  // Only a point on the curve can be encrypted for.
  try { const e = createECDH(CURVE); e.generateKeys(); e.computeSecret(p256dh); } catch { throw bad('webPush.keys.p256dh is not valid'); }
  // What was checked is what gets posted to: the parsed address, not the text it came from.
  return { endpoint: url.href, p256dh: p256dh.toString('base64url'), auth: auth.toString('base64url') };
}

// --- the message ---
const hkdf = (secret, salt, info, length) => Buffer.from(hkdfSync('sha256', secret, salt, info, length));
// text for one subscription as an aes128gcm body with a single record. privateKey, salt: for tests.
export function encrypt(text, { p256dh, auth }, { privateKey, salt = randomBytes(16) } = {}) {
  const ecdh = createECDH(CURVE);
  if (privateKey) ecdh.setPrivateKey(privateKey); else ecdh.generateKeys();
  const theirs = Buffer.from(p256dh, 'base64url'), ours = ecdh.getPublicKey();
  const ikm = hkdf(ecdh.computeSecret(theirs), Buffer.from(auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32);
  const cipher = createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const head = Buffer.alloc(5);
  head.writeUInt32BE(RECORD, 0); head[4] = ours.length;
  return Buffer.concat([salt, head, ours, cipher.update(text), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]); // 2: the last record
}

// --- the server's key ---
// The key pair browsers subscribe with, made on first use. A new one ends every subscription, so an
// unreadable file is an error and not replaced. dir: the data directory; null keeps it in memory (tests).
export function loadVapidKey(dir) {
  const path = dir && join(dir, 'vapid.pem');
  let pem = null;
  if (path) try { pem = readFileSync(path, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const key = pem === null ? generateKeyPairSync('ec', { namedCurve: CURVE }).privateKey : createPrivateKey(pem);
  if (key.asymmetricKeyDetails?.namedCurve !== CURVE) throw new Error('not a P-256 private key');
  if (path && pem === null) {
    writeFileSync(`${path}.tmp`, key.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  }
  const { x, y } = createPublicKey(key).export({ format: 'jwk' });
  return { key, publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]).toString('base64url') };
}

// vapid: loadVapidKey(). contact: config.webPush.contact. fetch, requestMs, backoffMs, now, log: for tests.
export function createWebPush({ vapid, contact }, { fetch = globalThis.fetch, requestMs = REQUEST_MS, backoffMs, now = Date.now, log } = {}) {
  const delivery = createDelivery({ backoffMs, now, log });
  const stop = new AbortController();
  const tokens = new Map(); // push service -> { value, until }
  function authorization(origin) {
    let t = tokens.get(origin);
    if (!t || now() > t.until) {
      const exp = now() + JWT_MS;
      t = { value: signJwt({ typ: 'JWT' }, { aud: origin, exp: Math.floor(exp / 1000), sub: contact }, vapid.key), until: exp - JWT_MS / 2 };
      tokens.set(origin, t);
    }
    return `vapid t=${t.value}, k=${vapid.publicKey}`;
  }

  return {
    // subscription: parseSubscription(). pass: server/alerts.js passOf(). -> { ok, dead, reason }
    async alert(device, subscription, pass, t) {
      const { endpoint } = subscription, { origin } = new URL(endpoint);
      const body = encrypt(JSON.stringify({ ...passWords(pass, t), alert: alertView(pass) }), subscription);
      return delivery.deliver('web push: alert', pass.startAt, async () => {
        const r = await fetch(endpoint, {
          method: 'POST', body, redirect: 'manual', signal: AbortSignal.any([stop.signal, AbortSignal.timeout(requestMs)]),
          headers: {
            authorization: authorization(origin), 'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm',
            ttl: String(Math.max(0, Math.floor((pass.startAt - now()) / 1000))), // of no use once the plane is in sight
            urgency: 'high',
            topic: pass.id.replaceAll('-', ''), // at most 32 characters; a newer message for the pass replaces one still waiting
          },
        });
        r.body?.cancel().catch(() => {});
        return { status: r.status, dead: r.status === 404 || r.status === 410, retryAfterMs: retryAfterMs(r.headers.get('retry-after')) };
      });
    },
    close() { delivery.close(); stop.abort(); },
  };
}
