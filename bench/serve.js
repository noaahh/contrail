// Benchmark server: the built app plus a deterministic aircraft feed (/api/stream and /api/aircraft),
// so every run sees the same sky. Routes, flight details, history and the logbook are canned.
//   bun bench/serve.js [--port 5190] [--dir dist] [--count 150] [--seed 1] [--replay recording.jsonl]
//                      [--history 0] [--airport 0]   (no pass history, no airport: the empty states)
// Home, radius, elevation and map style come from config.json (or PLANE_GAZING_CONFIG) like the real server,
// so a fixture never holds a real location. A made-up airport 12 km north of home is added.
// GET /bench/set?count=250&seed=2 restarts the synthetic sky (the harness reloads the page after);
// history=0 or 1 empties or refills the made-up week of passes.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { loadConfig, publicConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createStream } from '../server/stream.js';
import { benchAirport, createTraffic } from './traffic.js';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
  .map((a) => a.trim().split(/\s+/)).map(([k, v]) => [k, v ?? true]));
const PORT = +(args.port ?? 5190);
const ROOT = new URL(`../${args.dir ?? 'dist'}`, import.meta.url).pathname;

const config = loadConfig();
const airport = benchAirport(config.location), withAirport = args.airport !== '0'; // --airport 0: none (an empty state)
const pub = publicConfig(config, withAirport ? [airport.config] : []); // only the made-up airport: no OurAirports download

// A week of made-up passes in an in-memory store, so Tonight and the collection have something to
// show. /bench/set?history=0 empties it (the empty states), history=1 fills it again.
const FLEET = [
  ['SWR', 'Swiss', 'A20N', 'Airbus A320neo', 30], ['EZY', 'easyJet', 'A320', 'Airbus A320', 24], ['DLH', 'Lufthansa', 'A321', 'Airbus A321', 14],
  ['SWR', 'Swiss', 'BCS3', 'Airbus A220-300', 12], ['EDW', 'Edelweiss', 'A333', 'Airbus A330-300', 5], ['UAE', 'Emirates', 'B77W', 'Boeing 777-300ER', 3],
  ['AUA', 'Austrian', 'E195', 'Embraer E195', 4], ['RYR', 'Ryanair', 'B738', 'Boeing 737-800', 8], ['AUA', 'Austrian', 'E190', 'Embraer E190', 6],
  ['BAW', 'British Airways', 'BCS1', 'Airbus A220-100', 4], ['KLM', 'KLM', 'B77W', 'Boeing 777-300ER', 3], ['ADB', 'Antonov Airlines', 'A124', 'Antonov An-124', 1],
];
let history;
function fillHistory(on = true, now = Date.now()) {
  history = openStore(null);
  if (!on) return;
  let k = 0;
  for (let day = 6; day >= 0; day--) {
    for (const [prefix, airline, type, model, n] of FLEET) {
      for (let i = 0; i < Math.ceil(n / 7) + (day === 2 && type === 'A124'); i++) {
        if (type === 'A124' && day !== 2) continue;
        const at = now - day * 86400000 - ((k * 7919) % 50400000) - 600000;
        if (at > now - 120000) continue;
        k++;
        history.recordPass({ hex: (0x4b0000 + k).toString(16), callsign: `${prefix}${100 + (k % 900)}`, registration: null, type, model,
          origin: k % 2 ? 'ORG' : 'DST', destination: k % 2 ? 'DST' : 'ORG', airline, dist: 800 + (k * 431) % 9000, elev: 30, maxElev: 20 + (k * 13) % 70,
          alt: 9000, bearing: (k * 47) % 360, src: 'bench', own: false, firstAt: at - 60000, lastAt: at + 60000, at });
      }
    }
  }
}
fillHistory(args.history !== '0');

let traffic, replay;
function reset({ count = +(args.count ?? 150), seed = +(args.seed ?? 1) } = {}) {
  traffic = { count, seed, ...createTraffic({ location: config.location, radiusNm: config.radiusNm, count, seed }) };
}
reset();

// A recording (bench/record.js) is replayed in a loop, shifted to the current time.
if (args.replay) {
  const frames = readFileSync(args.replay, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const t0 = Date.now(), r0 = frames[0].now, span = frames.at(-1).now - r0 + 2000;
  replay = (now) => {
    const lap = Math.floor((now - t0) / span), shift = t0 - r0 + lap * span;
    const at = r0 + (now - t0) - lap * span;
    let f = frames[0];
    for (const x of frames) { if (x.now <= at) f = x; else break; }
    return { ...f, now: f.now + shift, ac: f.ac.map((a) => ({ ...a, pos_at: a.pos_at + shift })),
      sources: f.sources.map((s) => ({ ...s, at: s.at && s.at + shift })) };
  };
}

// What server/app.js adds from its lookups: a route for most callsigns, the model for some.
const place = (code, city, dLat, dLon) => ({ code, icao: null, city, name: city, lat: config.location.lat + dLat, lon: config.location.lon + dLon });
const ROUTES = [
  { origin: place('ORG', 'Origin', -6, -9), destination: place('DST', 'Destination', 8, 12), airline: 'Bench Air' },
  { origin: place('DST', 'Destination', 8, 12), destination: place('ORG', 'Origin', -6, -9), airline: 'Bench Air' },
  null,
];
const enrich = (a, i) => (a.flight ? { ...a, route: ROUTES[i % 3], ...(i % 2 && { model: 'Airbus A320', owner: 'Bench Air' }) } : a);

function aircraft(now = Date.now()) {
  if (replay) return replay(now);
  const ac = traffic.snapshot(now).map(enrich);
  return {
    now, ac,
    sources: [{
      id: 'bench', kind: 'readsb', own: true, at: now - 300, error: null, count: ac.length, msgRate: 420,
      coverage: Array.from({ length: 12 }, (_, i) => 60000 + ((i * 37) % 11) * 4000),
    }],
    airports: withAirport ? [airport.summary(now)] : [],
  };
}

const json = (req, body) => {
  const text = JSON.stringify(body), headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (/\bgzip\b/.test(req.headers.get('accept-encoding') ?? '')) {
    return new Response(gzipSync(text), { headers: { ...headers, 'Content-Encoding': 'gzip' } });
  }
  return new Response(text, { headers });
};

// The stream pushes a snapshot every second, like the real server with live sources.
let version = 0, snap = null;
const current = () => {
  if (!snap) {
    const { airports, ...rest } = aircraft();
    snap = { version: ++version, aircraft: JSON.stringify(rest), airports: JSON.stringify(airports) };
  }
  return snap;
};
const stream = createStream({ current, minIntervalMs: 1000 });
setInterval(() => { snap = null; stream.changed(); }, 1000);

const server = Bun.serve({
  port: PORT,
  idleTimeout: 0, // event streams stay open
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/api/aircraft') return json(req, aircraft());
    if (url.pathname === '/api/stream') return stream.connect(req, new Headers());
    if (url.pathname === '/api/config') return json(req, pub);
    if (url.pathname.startsWith('/api/flight/')) {
      const hex = url.pathname.split('/').pop();
      return json(req, { hex, status: 'ok', aircraft: { registration: 'HB-XXX', type: 'A320-214', manufacturer: 'Airbus', owner: 'Bench Air', photo: null } });
    }
    if (url.pathname === '/api/history') {
      const passes = history.history({ since: +(url.searchParams.get('since') ?? 0), until: +(url.searchParams.get('until') ?? 8.64e15), limit: +(url.searchParams.get('limit') ?? 50) });
      return json(req, { passes: passes.map((p) => ({ ...p, originCity: p.origin === 'ORG' ? 'Origin' : 'Destination', destinationCity: p.destination === 'ORG' ? 'Origin' : 'Destination' })), today: history.stats().totals.today });
    }
    if (url.pathname === '/api/upper-air') return json(req, { status: 'off' });
    if (url.pathname === '/api/places') return json(req, { ORG: ROUTES[0].origin, DST: ROUTES[0].destination });
    if (url.pathname === '/api/sightings') return json(req, history.sightings.list());
    if (url.pathname.startsWith('/api/sightings/')) {
      const id = url.pathname.split('/').pop();
      if (req.method === 'DELETE') { history.sightings.unmark(id); return new Response(null, { status: 204 }); }
      if (req.method === 'PUT') return json(req, history.sightings.mark({ ...await req.json(), id }));
    }
    if (url.pathname.startsWith('/api/profile/')) {
      const hex = url.pathname.split('/').pop();
      return json(req, { hex, visits: history.visitsOf(hex) });
    }
    if (url.pathname === '/api/stats') return json(req, history.stats());
    if (url.pathname.startsWith('/api/seen')) {
      if (req.method === 'DELETE') return new Response(null, { status: 204 });
      return json(req, req.method === 'POST' ? { imported: 0, seen: [] } : req.method === 'PUT' ? {} : []);
    }
    if (url.pathname === '/bench/set') {
      if (url.searchParams.has('history')) fillHistory(url.searchParams.get('history') !== '0');
      reset({ count: +(url.searchParams.get('count') ?? traffic.count), seed: +(url.searchParams.get('seed') ?? traffic.seed) });
      return json(req, { count: traffic.count, seed: traffic.seed });
    }
    if (url.pathname.includes('..')) return new Response(null, { status: 404 });
    const file = Bun.file(ROOT + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (!(await file.exists())) return new Response(null, { status: 404 });
    const cache = url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    return new Response(file, { headers: { 'Cache-Control': cache } });
  },
});
console.log(`bench server on ${server.url} (${replay ? `replaying ${args.replay}` : `${traffic.count} synthetic aircraft`}, dir ${ROOT})`);
