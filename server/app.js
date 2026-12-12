// The /api/* routes, shared by the production server (server/index.js) and the Vite dev server,
// and everything behind them: the feed, the lookups, the pass recorder and the store.
import { gzipSync } from 'node:zlib';
import { publicConfig } from './config.js';
import { createFeed } from './feed.js';
import { createSources } from './sources/index.js';
import { createAirports } from './airports.js';
import { autoAirports } from './ourairports.js';
import { fromHome } from './aircraft.js';
import { dayOf, openStore } from './store.js';
import { adsbdb, createLookup } from './lookup.js';
import { createPassRecorder } from './passes.js';
import { createStream } from './stream.js';

const IDLE_GRACE_MS = 60000; // sources that pause when idle keep going this long after the last browser
const ENRICH_MS = 5000;
const DETAILS_PRIO_M = 20000; // aircraft details queue behind the routes of planes this much closer
const BACKFILL_MS = 12 * 3600000;

// corsOrigins: web app origins allowed to use the API when it is hosted elsewhere (VITE_API_URL).
// store, sources, fetch, heartbeatMs, minPushMs: for tests.
export function createApp(config, { corsOrigins = [], store, sources, fetch, heartbeatMs, minPushMs } = {}) {
  const db = store ?? openStore(config.dataDir);
  const allowed = new Set(corsOrigins);
  const home = config.location;

  // --- lookups ---
  const lk = config.lookup;
  const lookup = createLookup({
    store: db.lookups,
    remote: lk.url && adsbdb({ url: lk.url, timeoutMs: lk.timeoutMs, fetch }),
    delayMs: lk.delayMs,
    onResult(kind, key, e) {
      dirty = true;
      stream.changed();
      if (e.status !== 'ok') return;
      const since = Date.now() - BACKFILL_MS;
      if (kind === 'route') db.fillRoute(key, routeColumns(e.data), since);
      else db.fillAircraft(key, aircraftColumns(e.data), since);
    },
  });
  const routeColumns = (r) => ({ origin: r.origin.code, destination: r.destination.code, airline: r.airline });
  const aircraftColumns = (a) => ({ registration: a.registration, type: a.icaoType, model: [a.manufacturer, a.type].filter(Boolean).join(' ') || null });
  const detailsOf = (hex) => { const e = lookup.get('aircraft', hex); return e?.status === 'ok' ? e.data : null; };

  // Route and owner/model of every aircraft in view, closest first in the lookup queue.
  // route: omitted while pending, null when not on file (or no callsign), 'error' when failing.
  function enrich(list) {
    return list.map((a) => {
      const dist = fromHome(home, a.lat, a.lon).dist, cs = a.flight?.trim();
      const out = { ...a };
      const r = cs ? lookup.get('route', cs, dist) : { status: 'none' };
      if (r) out.route = r.status === 'ok' ? r.data : r.status === 'error' ? 'error' : null;
      const d = lookup.get('aircraft', a.hex, dist + DETAILS_PRIO_M);
      if (d?.status === 'ok') {
        if (d.data.owner) out.owner = d.data.owner;
        const model = aircraftColumns(d.data).model;
        if (model) out.model = model;
      }
      return out;
    });
  }

  // --- passes and the daily summary, from every pull ---
  const h = config.history;
  const recorder = createPassRecorder({
    home, passKm: h.passKm, minElevDeg: h.minElevDeg, blocked: config.blocked,
    onPass(p) {
      const r = p.callsign && lookup.get('route', p.callsign);
      if (r?.status === 'ok') Object.assign(p, routeColumns(r.data));
      const d = detailsOf(p.hex);
      if (d) {
        const c = aircraftColumns(d);
        p.registration ??= c.registration; p.type ??= c.type; p.model = c.model ?? p.model;
      }
      db.recordPass(p);
      statsCache = null;
      console.log(`pass: ${p.callsign ?? p.hex} ${p.type ?? ''} ${(p.dist / 1000).toFixed(1)} km, ${Math.round(p.elev)}° up`);
    },
  });

  // Distinct aircraft heard today, by any source and by your own receivers, and the furthest
  // position your receivers heard. The sets avoid writing what is already counted.
  let today = { day: null, seen: new Set(), maxRange: 0 };
  function daily(aircraft, source, now) {
    const day = dayOf(now);
    if (today.day !== day) today = { day, seen: new Set(db.heardToday(now).map((r) => (r.own ? 'o' : 'a') + r.hex)), maxRange: 0 };
    const any = [], own = [];
    let range = 0;
    for (const a of aircraft) {
      const dist = fromHome(home, a.lat, a.lon).dist;
      if (source.own && dist < 650000) range = Math.max(range, dist);
      if (dist > config.radiusNm * 1852) continue;
      for (const [key, list] of [['a', any], ...(source.own ? [['o', own]] : [])]) {
        if (!today.seen.has(key + a.hex)) { today.seen.add(key + a.hex); list.push(a.hex); }
      }
    }
    const longer = range > today.maxRange ? (today.maxRange = range) : 0;
    if (any.length) db.heard(any, false, 0, now);
    if (own.length || longer) db.heard(own, true, longer, now);
  }

  // --- the feed ---
  const { auto, list } = config.airports;
  // Found automatically, the airports come in the background once feed.start() runs; until then
  // the list is empty and the feed and /api/config work without them.
  const airports = createAirports(auto ? [] : list, {
    resolve: auto && autoAirports({ ...auto, location: config.location, overrides: list }, { dir: config.dataDir }),
  });
  let lastWatched = 0;
  const watched = () => { lastWatched = Date.now(); };
  const feed = createFeed({
    area: config, sources: sources ?? createSources(config), airports,
    coverage: db.loadCoverage(),
    isWatched: () => stream.clients() > 0 || Date.now() - lastWatched < IDLE_GRACE_MS,
    observers: [(aircraft, source, now) => recorder.observe(aircraft, source, now), daily],
  });

  // --- the snapshot, built once per change rather than per request ---
  let cache = null, dirty = true, version = 0;
  function current(now = Date.now()) {
    if (cache && !dirty && now - cache.at < ENRICH_MS) return cache; // rebuilt now and then to drop stale planes
    dirty = false;
    const snap = feed.snapshot(now);
    const aircraft = JSON.stringify({ now: snap.now, ac: enrich(snap.ac), sources: snap.sources });
    const runways = JSON.stringify(snap.airports);
    cache = { at: now, version: ++version, aircraft, airports: runways, full: `${aircraft.slice(0, -1)},"airports":${runways}}`, gz: null };
    return cache;
  }
  const stream = createStream({ current, heartbeatMs, minIntervalMs: minPushMs });
  feed.onChange(() => { dirty = true; stream.changed(); });

  // A pass row stores airport codes; the cities are in the route lookup, when it is on file.
  function withCities(p) {
    const r = p.origin && lookup.peek('route', p.callsign);
    if (r?.status !== 'ok') return p;
    return { ...p, originCity: r.data.origin.city ?? null, destinationCity: r.data.destination.city ?? null };
  }

  let statsCache = null;
  const stats = () => {
    if (!statsCache || Date.now() - statsCache.at > 60000) statsCache = { at: Date.now(), body: db.stats() };
    return statsCache.body;
  };

  // --- routes ---
  const gzipOk = (req) => /\bgzip\b/.test(req.headers.get('accept-encoding') ?? '');
  function send(req, headers, body, gz) {
    headers.set('Content-Type', 'application/json');
    // Phones fetch the aircraft list often; it shrinks to about a fifth.
    if (body.length > 1024 && gzipOk(req)) {
      headers.set('Content-Encoding', 'gzip');
      return new Response(gz?.() ?? gzipSync(body), { headers });
    }
    return new Response(body, { headers });
  }
  const json = (req, headers, value) => send(req, headers, JSON.stringify(value));
  const int = (v, def, max) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : def; };
  const HEX = /^[0-9a-f~]{1,10}$/i;

  async function body(req) {
    if (!/^application\/json\b/.test(req.headers.get('content-type') ?? '')) throw Object.assign(new Error('expects application/json'), { status: 415 });
    try { return await req.json(); } catch { throw Object.assign(new Error('bad JSON'), { status: 400 }); }
  }

  // [method, path pattern, handler(req, headers, match, url)]
  const routes = [
    ['GET', /^\/api\/config$/, (req, headers) => json(req, headers, publicConfig(config, airports.list()))],
    ['GET', /^\/api\/aircraft$/, (req, headers) => {
      watched();
      const c = current();
      return send(req, headers, c.full, () => (c.gz ??= gzipSync(c.full)));
    }],
    ['GET', /^\/api\/stream$/, (req, headers) => { watched(); return stream.connect(req, headers); }],
    ['GET', /^\/api\/flight\/([^/]+)$/, async (req, headers, [, hex]) => {
      if (!HEX.test(hex)) return new Response(null, { status: 404, headers });
      hex = hex.toLowerCase();
      const e = await lookup.wait('aircraft', hex, 4000);
      return json(req, headers, { hex, status: e?.status ?? 'pending', aircraft: e?.status === 'ok' ? e.data : null });
    }],
    ['GET', /^\/api\/history$/, (req, headers, _, url) => json(req, headers, {
      passes: db.history({ since: int(url.searchParams.get('since'), 0, 8.64e15), limit: int(url.searchParams.get('limit'), 50, 500) }).map(withCities),
      today: db.countDay(dayOf(Date.now())),
    })],
    ['GET', /^\/api\/stats$/, (req, headers) => json(req, headers, stats())],
    ['GET', /^\/api\/seen$/, (req, headers) => json(req, headers, db.seen.list())],
    // An old browser logbook (localStorage), sent once; entries already here are kept.
    ['POST', /^\/api\/seen$/, async (req, headers) => {
      const entries = await body(req);
      if (!Array.isArray(entries)) return new Response(null, { status: 400, headers });
      const imported = db.db.tx(() => entries.filter((e) => db.seen.mark(e, false)).length);
      return json(req, headers, { imported, seen: db.seen.list() });
    }],
    ['PUT', /^\/api\/seen\/([^/]+)$/, async (req, headers, [, hex]) => {
      const e = await body(req);
      if (!HEX.test(hex) || !db.seen.mark({ ...e, hex })) return new Response(null, { status: 400, headers });
      return json(req, headers, db.seen.list().find((x) => x.hex === hex.toLowerCase()));
    }],
    ['DELETE', /^\/api\/seen\/([^/]+)$/, (req, headers, [, hex]) => {
      db.seen.unmark(hex);
      return new Response(null, { status: 204, headers });
    }],
  ];

  // Request -> Response (or a promise of one) for /api/*, null for anything else.
  function handle(req) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return null;
    const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin, Accept-Encoding' });
    const origin = req.headers.get('origin');
    if (allowed.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
    const matching = routes.filter(([, re]) => re.test(url.pathname));
    if (!matching.length) return new Response(null, { status: 404, headers });
    const methods = matching.map(([m]) => m);
    if (req.method === 'OPTIONS' && allowed.has(origin)) { // CORS preflight for the logbook writes
      headers.set('Access-Control-Allow-Methods', methods.join(', '));
      headers.set('Access-Control-Allow-Headers', 'Content-Type');
      return new Response(null, { status: 204, headers });
    }
    const route = matching.find(([m]) => m === req.method);
    if (!route) {
      headers.set('Allow', methods.join(', '));
      return new Response(null, { status: 405, headers });
    }
    return (async () => {
      try {
        return await route[2](req, headers, url.pathname.match(route[1]), url);
      } catch (e) {
        if (!e.status) console.error(`${req.method} ${url.pathname}:`, e);
        return new Response(e.status ? e.message : null, { status: e.status ?? 500, headers });
      }
    })();
  }

  // --- lifecycle ---
  const timers = [];
  function start() {
    feed.start();
    lookup.start();
    db.prune(h.retainDays);
    timers.push(
      setInterval(() => enrich(feed.snapshot().ac), ENRICH_MS), // lookups go on with no browser open
      setInterval(() => recorder.sweep(), 30000), // passes end even if every source went quiet
      setInterval(saveCoverage, 60000),
      setInterval(() => db.prune(h.retainDays), 6 * 3600000),
    );
  }
  function saveCoverage() {
    for (const s of feed.snapshot().sources) if (s.coverage) db.saveCoverage(s.id, s.coverage);
  }
  async function stop() {
    feed.stop();
    stream.close();
    for (const id of timers) clearInterval(id);
    timers.length = 0;
    recorder.flush();
    saveCoverage();
    await lookup.stop();
    if (!store) db.close();
  }

  return { feed, lookup, recorder, store: db, stream, handle, start, stop, current };
}

export const corsFromEnv = (env = process.env) => (env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
