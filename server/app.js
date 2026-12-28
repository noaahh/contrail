// The /api/* routes, shared by the production server (server/index.js) and the Vite dev server,
// and everything behind them: the feed, the lookups, the pass recorder and the store, and the
// feeds around places away from home (server/visits.js).
import { gzipSync } from 'node:zlib';
import { nearHomeNm, publicConfig, SOURCE_KINDS } from './config.js';
import { createFeed } from './feed.js';
import { createSources } from './sources/index.js';
import { adsbApi } from './sources/adsb-api.js';
import { createAirports } from './airports.js';
import { autoAirports } from './ourairports.js';
import { NM } from '../core/geo.js';
import { fromHome } from './aircraft.js';
import { openStore } from './store.js';
import { dayOf } from '../core/time.js';
import { adsbdb, createLookup } from './lookup.js';
import { createPassRecorder } from './passes.js';
import { createView, ENRICH_MS } from './view.js';
import { createVisits, placeOf } from './visits.js';
import { createPlaces, parseCodes } from './places.js';
import { createUpperAir, upperAirOptions, upperAirRoute } from './upper-air.js';
import { newId } from '../core/sightings.js';
import { createDevices } from './devices.js';
import { createOverhead } from './overhead.js';
import { createHomeHorizon } from './horizon.js';
import { createStation } from './station.js';
import { createTracks } from './tracks.js';
import { createFramesStream } from './frames.js';
import { spanOf } from '../core/health.js';
import { ARCHIVE_MAX } from '../core/archive.js';
import { TRACKS_MAX } from '../core/tracks.js';
import { createAlerts, TICK_MS } from './alerts.js';
import { alertView } from './alert-copy.js';
import { createApns } from './apns.js';
import { createWebPush, loadVapidKey } from './web-push.js';

const DETAILS_PRIO_M = 20000; // aircraft details queue behind the routes of planes this much closer
const BACKFILL_MS = 12 * 3600000;
const REAP_MS = 30000;

// corsOrigins: web app origins allowed to use the API when it is hosted elsewhere (VITE_API_URL).
// store, sources, visitSource (def, area) => source, fetch, heartbeatMs, minPushMs, apnsOptions,
// webPushOptions (createWebPush's, and allowEndpoint of createDevices): for tests.
export function createApp(config, { corsOrigins = [], store, sources, visitSource = adsbApi, fetch, heartbeatMs, minPushMs, framesFlushMs, apnsOptions, webPushOptions } = {}) {
  const db = store ?? openStore(config.dataDir, { simulated: config.simulated });
  const places = createPlaces({ dir: config.dataDir });
  const allowed = new Set(corsOrigins);
  const home = config.location;

  // --- lookups ---
  const lk = config.lookup;
  const lookup = createLookup({
    store: db.lookups,
    remote: lk.url && adsbdb({ url: lk.url, timeoutMs: lk.timeoutMs, fetch }),
    delayMs: lk.delayMs,
    onResult(kind, key, e) {
      for (const v of [homeView, ...visits.list().map((a) => a.view)]) v.changed();
      if (e.status !== 'ok') return;
      const since = Date.now() - BACKFILL_MS;
      if (kind === 'route') db.fillRoute(key, routeColumns(e.data), since);
      else db.fillAircraft(key, aircraftColumns(e.data), since);
    },
  });
  const routeColumns = (r) => ({ origin: r.origin.code, destination: r.destination.code, airline: r.airline });
  const aircraftColumns = (a) => ({ registration: a.registration, type: a.icaoType, model: [a.manufacturer, a.type].filter(Boolean).join(' ') || null });
  const detailsOf = (hex) => { const e = lookup.get('aircraft', hex); return e?.status === 'ok' ? e.data : null; };

  // Route and owner/model of every aircraft in view, closest to centre first in the lookup queue.
  // route: omitted while pending, null when not on file (or no callsign), 'error' when failing.
  const enricher = (centre) => (list) => list.map((a) => {
    const dist = fromHome(centre, a.lat, a.lon).dist, cs = a.flight?.trim();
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
  const enrich = enricher(home);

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
      if (dist > config.radiusNm * NM) continue;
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
  // Watched while any browser looks, home or away: home's history keeps filling while you are out.
  // Two places then poll adsb.lol, close to its limit; a 429 backs off (server/feed.js).
  // A phone waiting for alerts counts as looking too, outside its quiet hours (server/alerts.js).
  const from = sources ?? createSources(config), horizon = createHomeHorizon(config, { fetch });
  const station = createStation({ dir: store ? null : config.dataDir, simulated: config.simulated, config, sources: from, horizon, compare: (now) => feed.compare(now) });
  const tracks = createTracks({ dir: store ? null : config.dataDir, simulated: config.simulated });
  const feed = createFeed({
    area: config, sources: from, airports, onPull: station.pulled,
    coverage: db.loadCoverage(),
    isWatched: () => homeView.isWatched() || visits.list().some((a) => a.view.isWatched()) || alerts.watching(),
    observers: [(aircraft, source, now) => recorder.observe(aircraft, source, now), daily, tracks.observe],
  });
  const homeView = createView({ feed, enrich, heartbeatMs, minPushMs });
  const frames = createFramesStream({ sources: from, known: feed.known, flushMs: framesFlushMs, heartbeatMs });

  // --- what is coming over home, and the alerts for it ---
  const devices = createDevices(db.db, { ...webPushOptions, timeZone: config.timeZone });
  // The key belongs with the subscriptions made for it, so it is kept where they are.
  let vapid = null;
  if (config.webPush) try { vapid = loadVapidKey(db.db.path === ':memory:' ? null : config.dataDir); } catch (e) { console.warn(`web push is off, vapid.pem in the data directory: ${e.code ?? e.message}`); }
  const overhead = createOverhead({ config, horizon, aircraft: (now) => { const s = feed.snapshot(now); return { ac: enrich(s.ac), sources: s.sources }; } });
  const alerts = createAlerts({ devices, overhead, log: () => db.sightings.list(), stats: () => stats(), timeZone: config.timeZone,
    apns: config.apns ? createApns(config.apns, apnsOptions) : null,
    web: vapid && createWebPush({ vapid, contact: config.webPush.contact }, webPushOptions) });

  // --- places away from home: one public source each, no passes, stats or coverage ---
  // The first adsb-api source in config.json, or adsb.lol when there is none (only a receiver).
  const visitDef = { ...(config.sources.find((s) => s.kind === 'adsb-api') ?? { ...SOURCE_KINDS['adsb-api'], kind: 'adsb-api', id: 'adsb.lol' }), own: false, whenIdle: 'pause' };
  let running = false;
  function openArea(centre) {
    const area = { location: centre, radiusNm: config.radiusNm };
    // Each area reads the OurAirports files once (and again only when they are refreshed).
    const runways = auto && createAirports([], { resolve: autoAirports({ ...auto, location: centre, overrides: [] }, { dir: config.dataDir }) });
    const feed = createFeed({ area, sources: [visitSource(visitDef, area)], airports: runways || null, isWatched: () => view.isWatched() });
    const view = createView({ feed, enrich: enricher(centre), watchedAt: Date.now(), heartbeatMs, minPushMs });
    if (running) feed.start();
    console.log(`visit ${centre.lat}, ${centre.lon}: open`);
    return {
      centre, feed, view, clients: view.clients, lastWatched: view.lastWatched,
      stop() { feed.stop(); view.close(); console.log(`visit ${centre.lat}, ${centre.lon}: closed`); },
    };
  }
  const visits = createVisits({ open: openArea });
  // The view a request is for: home's, or that of the place in ?lat=&lon=. null: too many places.
  function viewFor(url) {
    const at = placeOf(url.searchParams, home, nearHomeNm(config));
    return at ? visits.get(at)?.view ?? null : homeView;
  }
  function busy(headers) {
    headers.set('Content-Type', 'text/plain; charset=utf-8');
    return new Response('too many places watched at once', { status: 503, headers });
  }

  // A pass row stores airport codes; the cities are in the route lookup, when it is on file.
  function withCities(p) {
    const r = p.origin && lookup.peek('route', p.callsign);
    if (r?.status !== 'ok' || r.data.origin.code !== p.origin || r.data.destination.code !== p.destination) return p;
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
  // A time that has passed, in epoch ms; anything else is a mistake and must not become "everything".
  function past(v) {
    const t = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
    if (!Number.isSafeInteger(t) || t <= 0 || t > Date.now()) throw Object.assign(new Error('before: expects a time in the past, in epoch ms'), { status: 400 });
    return t;
  }
  const HEX = /^[0-9a-f~]{1,10}$/i;

  async function body(req) {
    if (!/^application\/json\b/.test(req.headers.get('content-type') ?? '')) throw Object.assign(new Error('expects application/json'), { status: 415 });
    try { return await req.json(); } catch { throw Object.assign(new Error('bad JSON'), { status: 400 }); }
  }

  // [method, path pattern, handler(req, headers, match, url)]
  const routes = [
    upperAirRoute(createUpperAir(upperAirOptions(config.upperAir), config.location, { fetch })),
    ['GET', /^\/api\/places$/, (req, headers, _, url) => json(req, headers, places(parseCodes(url.searchParams.get('codes'))))],
    ['GET', /^\/api\/config$/, (req, headers) => json(req, headers, publicConfig(config, airports.list(), vapid?.publicKey))],
    ['GET', /^\/api\/aircraft$/, (req, headers, _, url) => {
      const view = viewFor(url);
      if (!view) return busy(headers);
      view.watched();
      const c = view.current();
      return send(req, headers, c.full, () => (c.gz ??= gzipSync(c.full)));
    }],
    // Where the planes come from, for looking into the data. Unlike the two around it, asking does not
    // count as looking: it never makes a source that pauses poll.
    ['GET', /^\/api\/sources$/, (req, headers) => { const now = Date.now(); return json(req, headers, { now, sources: feed.sources(now) }); }],
    // Every plane as each source has it, before they are merged (feed.compare), and where it is from home:
    // az, el, dist, slant, hidden ('hill', 'blocked' or null), alt (ft or 'ground').
    ['GET', /^\/api\/compare$/, (req, headers) => {
      const now = Date.now();
      return json(req, headers, { now, sources: feed.sources(now), planes: feed.compare(now).map(({ at, ...p }) => {
        const { age, ...sight } = station.sight(at, now) ?? { az: null, el: null, dist: null, slant: null, hidden: null };
        return { ...p, ...sight, alt: at?.alt_baro ?? at?.alt_geom ?? null };
      }) });
    }],
    // What the antenna heard where, over the last ?days= (0: all there is).
    ['GET', /^\/api\/reception$/, (req, headers, _, url) => {
      const now = Date.now(), days = int(url.searchParams.get('days'), 7, 3650);
      return json(req, headers, { now, days, ...station.reception({ days, now }) });
    }],
    // The same by where on the ground the planes were, for the map.
    ['GET', /^\/api\/reception\/ground$/, (req, headers, _, url) => {
      const now = Date.now(), days = int(url.searchParams.get('days'), 7, 3650);
      return json(req, headers, { now, days, ...station.ground({ days, now }) });
    }],
    // How the sources did over ?span= (core/health.js SPANS).
    ['GET', /^\/api\/health$/, (req, headers, _, url) => {
      const now = Date.now(), span = spanOf(url.searchParams.get('span')), from = now - span.ms;
      return json(req, headers, { now, from, step: span.step, sources: feed.sources(now), ...station.health({ from, to: now, step: span.step }) });
    }],
    // The ways planes took (server/tracks.js): those under way at some time from ?since= to ?until=, of one
    // source (?src=) or aircraft (?hex=), the latest first.
    ['GET', /^\/api\/tracks$/, (req, headers, _, url) => {
      const q = url.searchParams;
      return json(req, headers, { now: Date.now(), ...tracks.list({ since: int(q.get('since'), 0, 8.64e15), until: int(q.get('until'), 8.64e15, 8.64e15),
        src: q.get('src'), hex: q.get('hex'), limit: int(q.get('limit'), TRACKS_MAX, TRACKS_MAX) }) });
    }],
    // How many flights went over each square of the ground in the last ?days= (0: all), by one source with ?src=.
    ['GET', /^\/api\/tracks\/heat$/, (req, headers, _, url) => {
      const now = Date.now(), days = int(url.searchParams.get('days'), 7, 3650);
      return json(req, headers, { now, days, ...tracks.heat({ days, now, src: url.searchParams.get('src') }) });
    }],
    ['GET', /^\/api\/tracks\/usage$/, (req, headers, _, url) => {
      const now = Date.now(), before = url.searchParams.get('before');
      return json(req, headers, { now, ...tracks.usage({ now, before: before == null ? null : past(before) }) });
    }],
    // Fewer points, or none, for the tracks that ended before a time that has to be given. A long job
    // answers { more: true } after a while: ask again.
    ['POST', /^\/api\/tracks\/compact$/, async (req, headers) => json(req, headers, await tracks.compact(past((await body(req))?.before)))],
    ['DELETE', /^\/api\/tracks$/, async (req, headers, _, url) => json(req, headers, await tracks.remove(past(url.searchParams.get('before'))))],
    ['GET', /^\/api\/stream$/, (req, headers, _, url) => {
      const view = viewFor(url);
      if (!view) return busy(headers);
      view.watched();
      return view.stream.connect(req, headers);
    }],
    // Live stream of raw Mode S frames from a receiver's Beast feed. Does not count as looking.
    ['GET', /^\/api\/frames$/, (req, headers, _, url) => frames.connect(req, headers, url)],
    ['GET', /^\/api\/flight\/([^/]+)$/, async (req, headers, [, hex]) => {
      if (!HEX.test(hex)) return new Response(null, { status: 404, headers });
      hex = hex.toLowerCase();
      const e = await lookup.wait('aircraft', hex, 4000);
      return json(req, headers, { hex, status: e?.status ?? 'pending', aircraft: e?.status === 'ok' ? e.data : null });
    }],
    // The passes predicted for home, as in the web app: t and window in seconds from now. Asking
    // counts as looking, so the first answer after a quiet time can be empty for a few seconds.
    ['GET', /^\/api\/passes$/, (req, headers) => {
      homeView.watched();
      const now = Date.now(), passes = overhead.passes(now);
      return json(req, headers, { now, horizon: overhead.horizon(), passes });
    }],
    // Phones that want alerts. PUT registers or changes; tokens and subscriptions are never sent back.
    ['PUT', /^\/api\/devices\/([^/]+)$/, async (req, headers, [, id]) => json(req, headers, devices.view(devices.put(id, await body(req))))],
    ['DELETE', /^\/api\/devices\/([^/]+)$/, (req, headers, [, id]) => {
      devices.remove(id);
      return new Response(null, { status: 204, headers });
    }],
    // The pass an alert was about, by the id in it, for a day: { startAt, bestAt, endAt, ... } in epoch ms.
    ['GET', /^\/api\/alerts\/([^/]+)$/, (req, headers, [, id]) => {
      const pass = devices.sent.get(id);
      return pass ? json(req, headers, alertView(pass)) : new Response(null, { status: 404, headers });
    }],
    // The update token of the Live Activity a push started; pass: the id in its attributes.
    ['PUT', /^\/api\/devices\/([^/]+)\/activities\/([^/]+)$/, async (req, headers, [, id, pass]) =>
      new Response(null, { status: devices.sent.setActivityToken(id, pass, await body(req)) ? 204 : 404, headers })],
    ['GET', /^\/api\/history$/, (req, headers, _, url) => json(req, headers, {
      passes: db.history({ since: int(url.searchParams.get('since'), 0, 8.64e15),
        until: int(url.searchParams.get('until'), 8.64e15, 8.64e15), limit: int(url.searchParams.get('limit'), 50, ARCHIVE_MAX) }).map(withCities),
      today: db.countDay(dayOf(Date.now())),
    })],
    ['GET', /^\/api\/stats$/, (req, headers) => json(req, headers, stats())],
    // The logbook: every sighting, newest first. PUT is idempotent (core/sightings.js): the same id,
    // or another mark of the same encounter, answers with the sighting already kept.
    ['GET', /^\/api\/sightings$/, (req, headers) => json(req, headers, db.sightings.list())],
    ['PUT', /^\/api\/sightings\/([^/]+)$/, async (req, headers, [, id]) => {
      const s = db.sightings.mark({ ...await body(req), id });
      return s ? json(req, headers, s) : new Response(null, { status: 400, headers });
    }],
    ['DELETE', /^\/api\/sightings\/([^/]+)$/, (req, headers, [, id]) => {
      db.sightings.unmark(id);
      return new Response(null, { status: 204, headers });
    }],
    ['DELETE', /^\/api\/sightings\/([^/]+)\/place$/, (req, headers, [, id]) =>
      new Response(null, { status: db.sightings.removePlace(id) ? 204 : 404, headers })],
    // One aircraft's passes over home (visits, whether or not you looked up).
    ['GET', /^\/api\/profile\/([^/]+)$/, (req, headers, [, hex]) => {
      if (!HEX.test(hex)) return new Response(null, { status: 404, headers });
      return json(req, headers, { hex: hex.toLowerCase(), visits: db.visitsOf(hex) });
    }],
    // The API before sightings, for a browser still running an older build: one entry per
    // aircraft (its latest sighting). PUT marks the current encounter, DELETE takes back the latest.
    ['GET', /^\/api\/seen$/, (req, headers) => json(req, headers, db.sightings.latest())],
    // An old browser logbook (localStorage), sent once; entries already here are kept.
    ['POST', /^\/api\/seen$/, async (req, headers) => {
      const entries = await body(req);
      if (!Array.isArray(entries)) return new Response(null, { status: 400, headers });
      const imported = db.db.tx(() => entries.filter((e) => db.sightings.importOld(e)).length);
      return json(req, headers, { imported, seen: db.sightings.latest() });
    }],
    ['PUT', /^\/api\/seen\/([^/]+)$/, async (req, headers, [, hex]) => {
      const e = await body(req);
      const s = HEX.test(hex) && db.sightings.mark({ ...e, hex, id: newId() });
      return s ? json(req, headers, s) : new Response(null, { status: 400, headers });
    }],
    ['DELETE', /^\/api\/seen\/([^/]+)$/, (req, headers, [, hex]) => {
      if (HEX.test(hex)) db.sightings.unmarkLatest(hex);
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
    running = true;
    station.start();
    tracks.start();
    feed.start();
    for (const a of visits.list()) a.feed.start();
    lookup.start();
    db.prune(h.retainDays);
    timers.push(
      setInterval(() => enrich(feed.snapshot().ac), ENRICH_MS), // lookups go on with no browser open
      setInterval(() => recorder.sweep(), 30000), // passes end even if every source went quiet
      setInterval(saveCoverage, 60000),
      setInterval(() => db.prune(h.retainDays), 6 * 3600000),
      setInterval(() => visits.reap(), REAP_MS),
      setInterval(() => devices.sent.prune(), 3600000),
      setInterval(() => alerts.tick(), TICK_MS),
    );
  }
  function saveCoverage() {
    for (const s of feed.snapshot().sources) if (s.coverage) db.saveCoverage(s.id, s.coverage);
  }
  async function stop() {
    running = false;
    feed.stop();
    frames.close();
    for (const s of from) s.frames?.close?.();
    homeView.close();
    visits.close();
    for (const id of timers) clearInterval(id);
    timers.length = 0;
    recorder.flush();
    saveCoverage();
    await lookup.stop();
    await alerts.stop();
    station.stop();
    tracks.stop();
    if (!store) db.close();
  }

  return { feed, station, tracks, lookup, recorder, overhead, alerts, store: db, stream: homeView.stream, frames, visits, handle, start, stop, current: homeView.current };
}

export const corsFromEnv = (env = process.env) => (env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
