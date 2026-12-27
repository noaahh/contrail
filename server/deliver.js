// What the push senders share (server/apns.js, server/web-push.js): signed tokens, and trying again.
import { sign } from 'node:crypto';

const BACKOFF_MS = 1000, MAX_BACKOFF_MS = 30000;
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');

// A JSON web token signed with a P-256 key (ES256).
export function signJwt(header, claims, key) {
  const text = `${b64({ alg: 'ES256', ...header })}.${b64(claims)}`;
  return `${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

// The value of a Retry-After header in ms; 0 for none, or a date, which no push service here sends.
export const retryAfterMs = (v) => (Number(v) > 0 ? Number(v) * 1000 : 0);

// deliver(name, expiresAt, attempt) tries until it is taken, refused, or `expiresAt` is past.
// attempt() resolves { status, reason, dead, retryAfterMs } and rejects when the connection fails.
// -> { ok, dead, reason }, reason 'closed' when the server stops. dead: the token or subscription
// no longer works and should be forgotten.
export function createDelivery({ backoffMs = BACKOFF_MS, now = Date.now, log = console.warn }) {
  const waits = new Set();
  let closed = false;
  const sleep = (ms) => new Promise((resolve) => {
    const w = { resolve, timer: setTimeout(() => { waits.delete(w); resolve(); }, ms) };
    waits.add(w);
  });
  return {
    async deliver(name, expiresAt, attempt) {
      let reason = 'expired';
      for (let tries = 0; !closed && now() < expiresAt; tries++) {
        let wait = Math.min(backoffMs * 2 ** tries, MAX_BACKOFF_MS);
        try {
          const r = await attempt();
          if (r.status >= 200 && r.status < 300) return { ok: true, dead: false, reason: null };
          reason = r.reason ?? String(r.status);
          if (r.dead) return { ok: false, dead: true, reason };
          if (r.status !== 429 && r.status < 500) break; // it will not get better by asking again
          wait = Math.max(wait, r.retryAfterMs);
        } catch { reason = 'no answer'; } // not the error's own words: they can hold the address
        if (closed || now() + wait >= expiresAt) break;
        await sleep(wait);
      }
      if (!closed) log(`${name} not delivered (${reason})`);
      return { ok: false, dead: false, reason: closed ? 'closed' : reason };
    },
    close() {
      closed = true;
      for (const w of waits) { clearTimeout(w.timer); w.resolve(); }
      waits.clear();
    },
  };
}
