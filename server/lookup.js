// Routes (per callsign) and aircraft details (per hex), looked up once for every browser and kept
// in the store (server/store.js). Tiers are asked in order: local ones (none yet; a bulk dataset
// such as the tar1090-db aircraft CSV or VRS standing data would go here) answer at once, the
// remote one (adsbdb) through a single, polite queue: one request at a time, a pause between
// them, a timeout each, the closest aircraft first.
//
// An entry is { status: 'ok', data } | { status: 'none' } (not on file) | { status: 'error' }
// (failed, retried with backoff); undefined while pending.
import { HttpError, USER_AGENT } from './aircraft.js';

const H = 3600000;
const TTL = { route: 7 * 24 * H, aircraft: 30 * 24 * H }; // found: routes change with the season
const NONE_TTL = 6 * H; // not on file: maybe added later
const RETRY_MS = 60000, MAX_RETRY_MS = H; // failed: 1 min, doubling up to an hour
const WANTED_MS = 2 * 60000; // queued work nobody asked for again in this long is dropped
const RATE_LIMIT_PAUSE_MS = 60000;

// Compact forms of adsbdb's answers: only what the app shows.
const place = (a) => ({ code: a.iata_code || a.icao_code, icao: a.icao_code, city: a.municipality, name: a.name, lat: a.latitude, lon: a.longitude });
export const compactRoute = (r) => ({ origin: place(r.origin), destination: place(r.destination), airline: r.airline?.name ?? null });
export const compactAircraft = (a) => ({
  registration: a.registration ?? null, type: a.type ?? null, icaoType: a.icao_type ?? null, manufacturer: a.manufacturer ?? null,
  owner: a.registered_owner ?? null, country: a.registered_owner_country_name ?? null,
  photo: a.url_photo ?? null, thumbnail: a.url_photo_thumbnail ?? null,
});

// adsbdb (https://www.adsbdb.com). 404 and 400 mean "not on file" (400: not a callsign it knows
// how to read); anything else that is not 200 is a failure.
export function adsbdb({ url, timeoutMs = 8000, fetch = globalThis.fetch }) {
  const base = url.replace(/\/+$/, '');
  async function get(path) {
    const res = await fetch(`${base}${path}`, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) throw new HttpError(`adsbdb ${path}`, res);
    return (await res.json())?.response;
  }
  return {
    name: 'adsbdb',
    async route(cs) {
      const r = (await get(`/callsign/${encodeURIComponent(cs)}`))?.flightroute;
      return r?.origin && r?.destination ? compactRoute(r) : null;
    },
    async aircraft(hex) {
      const a = (await get(`/aircraft/${encodeURIComponent(hex)}`))?.aircraft;
      return a ? compactAircraft(a) : null;
    },
  };
}

// store: { get(kind, key), put(kind, key, entry) }; local: tiers answering synchronously with data,
// or null when they don't know; remote: one async tier (adsbdb above) or null for none.
// onResult(kind, key, entry) after every remote answer.
export function createLookup({ store, local = [], remote, delayMs = 500, onResult = () => {}, now = Date.now }) {
  const memo = new Map(); // "kind key" -> stored entry, or null for none stored
  const queue = new Map(); // "kind key" -> { kind, key, prio, wantedAt, waiters }
  let running = false, wake = null, timer = null, pausedUntil = 0, busy = null, cancel = null;

  function stored(kind, key) {
    const id = `${kind} ${key}`;
    if (!memo.has(id)) {
      if (memo.size > 20000) memo.clear();
      memo.set(id, store.get(kind, key));
    }
    return memo.get(id);
  }
  // A failed lookup waits for its retry time, even when an older answer is still served meanwhile.
  const fresh = (kind, e, t) => (e.retryAt ? t < e.retryAt : e.status === 'ok' ? t - e.at < TTL[kind] : t - e.at < NONE_TTL);

  // The current answer; queues a lookup if there is none or it is out of date (an outdated
  // answer is still returned meanwhile). prio: lower goes first, e.g. distance from home.
  function get(kind, key, prio = Infinity) {
    if (!key) return { status: 'none' };
    for (const tier of local) {
      const data = tier[kind]?.(key);
      if (data) return { status: 'ok', data };
    }
    const e = stored(kind, key), t = now();
    if (e && fresh(kind, e, t)) return e;
    if (!remote) return e ?? { status: 'none' };
    want(kind, key, prio, t);
    return e?.status === 'ok' || e?.status === 'error' ? e : undefined;
  }

  function want(kind, key, prio, t = now()) {
    const id = `${kind} ${key}`, job = queue.get(id);
    if (job) Object.assign(job, { prio: Math.min(prio, job.prio), wantedAt: t });
    else queue.set(id, { kind, key, prio, wantedAt: t, waiters: [] });
    wake?.();
  }

  // Waits up to ms for the answer, first in the queue (a browser is showing the flight card).
  function wait(kind, key, ms) {
    const e = get(kind, key, -1), job = queue.get(`${kind} ${key}`);
    if (!job || !ms || e?.status === 'ok') return Promise.resolve(e);
    return new Promise((resolve) => {
      const id = setTimeout(() => resolve(get(kind, key)), ms);
      job.waiters.push((entry) => { clearTimeout(id); resolve(entry); });
    });
  }

  function next() {
    const t = now();
    let best = null;
    for (const [id, job] of queue) {
      if (t - job.wantedAt > WANTED_MS && !job.waiters.length) { queue.delete(id); continue; }
      if (!best || job.prio < best.prio) best = job;
    }
    return best;
  }

  async function fetchOne(job) {
    const { kind, key } = job, prev = stored(kind, key);
    let entry;
    try {
      const data = await remote[kind](key);
      entry = data ? { status: 'ok', data, at: now() } : { status: 'none', at: now() };
    } catch (e) {
      const tries = (prev?.tries ?? 0) + 1;
      // A failed refresh keeps the old answer: still served, tried again later.
      entry = { ...(prev?.status === 'ok' ? prev : { status: 'error' }), at: prev?.status === 'ok' ? prev.at : now(), tries,
        retryAt: now() + Math.min(RETRY_MS * 2 ** (tries - 1), MAX_RETRY_MS) };
      if (prev?.status === 'ok') entry.status = 'ok';
      if (e.status === 429) pausedUntil = now() + (e.retryAfterMs ?? RATE_LIMIT_PAUSE_MS);
      if (tries === 1) console.warn(`lookup ${kind} ${key}: ${e.message}`);
    }
    store.put(kind, key, entry);
    memo.set(`${kind} ${key}`, entry);
    queue.delete(`${kind} ${key}`);
    for (const w of job.waiters) w(entry);
    try { onResult(kind, key, entry); } catch (e) { console.warn('lookup onResult:', e); }
  }

  // Idle sleeps end early when work comes in; the pause between requests does not.
  const sleep = (ms, wakeable) => new Promise((resolve) => {
    cancel = resolve;
    if (wakeable) wake = resolve;
    timer = setTimeout(resolve, ms);
  }).finally(() => { clearTimeout(timer); wake = cancel = null; });
  async function run() {
    while (running) {
      const paused = pausedUntil - now();
      const job = paused > 0 ? null : next();
      if (!job) {
        await sleep(paused > 0 ? paused : 60000, paused <= 0); // until want() or stop() wakes it
        continue;
      }
      await (busy = fetchOne(job));
      busy = null;
      if (running && delayMs) await sleep(delayMs, false);
    }
  }

  return {
    get, wait,
    peek: (kind, key) => (key ? stored(kind, key) : null), // what is on file, without asking for anything
    pending: () => queue.size,
    start() { if (!running && remote) { running = true; run(); } },
    async stop() {
      running = false;
      cancel?.();
      await busy;
    },
  };
}
