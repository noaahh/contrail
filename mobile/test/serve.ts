// A made-up Contrail server for the browser build: invented flights over an invented place, hills
// from a formula, any time of day. Only for looking at screens (test/shots.ts); nothing here is real.
//   bun test/serve.ts [--port 5391] [--dir dist]
// GET /test/set?hour=20.6&offline=1&quiet=1&hills=0 changes the scene; the clock starts again.
import { deflateSync } from 'node:zlib';
import { along, bearing, distance } from '../../core/geo.js';
import { createStream } from '../../server/stream.js';

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', '5391'), ROOT = new URL(`../${arg('dir', 'dist')}`, import.meta.url).pathname;
export const HOME = { lat: 46.5, lon: 7.5 };
const FT = 0.3048, KT = 0.514444;

// Each flight in a straight line: at `at` seconds it is `off` metres from home, square to its track.
type Flight = { hex: string; cs: string; reg: string; t: string; desc: string; alt: number; gs: number; track: number; at: number; off: number; vs?: number; airline?: string; from?: [string, string]; to?: [string, string]; maker?: string };
const FLIGHTS: Flight[] = [
  { hex: 'a00001', cs: 'IBE631', reg: 'EC-LRG', t: 'A319', desc: 'AIRBUS A-319', alt: 36000, gs: 440, track: 48, at: 395, off: 6000, airline: 'Iberia', from: ['MAD', 'Madrid'], to: ['ZRH', 'Zurich'] },
  { hex: 'a00002', cs: 'SWR22Q', reg: 'HB-JCA', t: 'BCS3', desc: 'AIRBUS A-220-300', alt: 33000, gs: 430, track: 300, at: 150, off: -19000, airline: 'Swiss', from: ['ZRH', 'Zurich'], to: ['LIS', 'Lisbon'] },
  { hex: 'a00003', cs: 'KLM1951', reg: 'PH-BXA', t: 'B738', desc: 'BOEING 737-800', alt: 37000, gs: 450, track: 130, at: 240, off: 26000, airline: 'KLM', from: ['AMS', 'Amsterdam'], to: ['FCO', 'Rome'] },
  { hex: 'a00004', cs: 'AUA45F', reg: 'OE-LWA', t: 'E195', desc: 'EMBRAER ERJ-190-200', alt: 24000, gs: 390, track: 80, at: 900, off: 9000, vs: 0, airline: 'Austrian', from: ['GVA', 'Geneva'], to: ['VIE', 'Vienna'] },
  { hex: 'a00005', cs: 'DLH9AB', reg: 'D-AINA', t: 'A20N', desc: 'AIRBUS A-320neo', alt: 38000, gs: 455, track: 190, at: -60, off: 14000, airline: 'Lufthansa', from: ['FRA', 'Frankfurt'], to: ['BCN', 'Barcelona'] },
  { hex: 'a00006', cs: 'HBKXA', reg: 'HB-KXA', t: 'C172', desc: 'CESSNA 172', alt: 6500, gs: 105, track: 20, at: 60, off: -9000 },
];
// Only with ?crowd=1: another one under the second, so that pointing there finds two.
// With ?doubt=1: callsigns whose routes these planes do not fly. The second one's is to the field nearby.
const DOUBTFUL: Flight[] = [
  { hex: 'a00008', cs: 'EJU68PZ', reg: 'OE-LSV', t: 'A20N', desc: 'AIRBUS A-320neo', alt: 14600, gs: 367, track: 60, at: 40, off: 3000, vs: 2900, airline: 'easyJet Europe', from: ['LIS', 'Lisbon'], to: ['GVA', 'Geneva'], maker: 'Airbus' },
  { hex: 'a00009', cs: 'DCT77', reg: 'D-IXAM', t: 'C25A', desc: 'CESSNA 525A Citation CJ2', alt: 12400, gs: 280, track: 95, at: 60, off: -5000, vs: 2900, from: ['LIS', 'Lisbon'], to: ['TAL', 'Talstadt'], maker: 'Cessna' },
];
// With ?evening=1: two more on their way, too far off for an exact time. With ?busy=1: three that come out together.
const more = (hex: string, cs: string, reg: string, t: string, desc: string, airline: string, track: number, at: number, off: number): Flight => ({ hex, cs, reg, t, desc, alt: 36000, gs: 440, track, at, off, airline, from: ['ZRH', 'Zurich'], to: ['LIS', 'Lisbon'] });
const EVENING = [more('a00010', 'SWR81K', 'HB-JCB', 'BCS3', 'AIRBUS A-220-300', 'Swiss', 275, 720, 4000), more('a00011', 'KLM73B', 'PH-BXB', 'B738', 'BOEING 737-800', 'KLM', 190, 1080, -5000)];
const BUSY = [more('a00012', 'SWR81K', 'HB-JCB', 'BCS3', 'AIRBUS A-220-300', 'Swiss', 275, 430, 4000), more('a00013', 'AUA7PX', 'OE-LWB', 'E195', 'EMBRAER ERJ-190-200', 'Austrian', 95, 450, 5000), more('a00014', 'KLM73B', 'PH-BXB', 'B738', 'BOEING 737-800', 'KLM', 190, 1080, -5000)];
// Where the invented routes lead: these airports are real.
const PORTS: Record<string, [number, number]> = { MAD: [40.47, -3.56], ZRH: [47.46, 8.55], LIS: [38.77, -9.13], AMS: [52.31, 4.76], FCO: [41.8, 12.25], GVA: [46.24, 6.11], VIE: [48.11, 16.57], FRA: [50.03, 8.57], BCN: [41.3, 2.08], BER: [52.36, 13.5], TAL: [HOME.lat + 0.14, HOME.lon + 0.12] };
const CROSSING: Flight = { hex: 'a00007', cs: 'EJU47KM', reg: 'OE-IJA', t: 'A320', desc: 'AIRBUS A-320', alt: 22000, gs: 390, track: 120, at: -134, off: 19000, airline: 'easyJet', from: ['GVA', 'Geneva'], to: ['BER', 'Berlin'] };
const scene = { air: true, streets: true, evening: false, busy: false, freeze: 0, crowd: false, doubt: false, stale: 0, late: 0, start: 0, hour: 20.633, offline: false, quiet: false, hills: true, away: false };
let began = Date.now();
// 20 June: a long evening, so every light has its hour.
const reset = () => { began = Date.now(); scene.start = Date.UTC(2026, 5, 20) + (scene.hour - 2) * 3600000; };
reset();
const now = () => scene.start + Date.now() - began;
const flying = () => [...FLIGHTS, ...(scene.doubt ? DOUBTFUL : []), ...(scene.crowd ? [CROSSING] : []), ...(scene.evening ? EVENING : []), ...(scene.busy ? BUSY : [])];
// freeze=20: the receiver hears nothing new after that.
// stale=20: nothing is heard of the second flight any more, 20 s after the start.
function aircraft() {
  const t = now(), s = (t - scene.start) / 1000, pos = Math.floor(t / 1000) * 1000;
  const ac = scene.quiet ? [] : flying().map((f) => {
    if (scene.stale && f === FLIGHTS[1] && s > scene.stale) { const u = scene.start + scene.stale * 1000; return fly(f, scene.stale, u, u); }
    return fly(f, s, t, pos);
  });
  return { now: t, ac, sources: [{ id: 'test', kind: 'readsb', own: true, at: scene.freeze ? Math.min(t - 300, scene.start + scene.freeze * 1000) : t - 300, error: null, count: ac.length, msgRate: 400 }], airports: scene.start ? [FIELD] : [] as unknown[] };
}
function fly(f: Flight, s: number, t: number, pos: number) {
    const side = along(HOME.lat, HOME.lon, f.track + 90, f.off), p = along(side.lat, side.lon, f.track, f.gs * KT * (s - f.at - (t - pos) / 1000));
    const end = (x?: [string, string]) => x && { code: x[0], city: x[1], name: x[1], icao: null, lat: PORTS[x[0]][0], lon: PORTS[x[0]][1] };
    return { hex: f.hex, flight: f.cs, r: f.reg, t: f.t, desc: f.desc, squawk: '1000', lat: p.lat, lon: p.lon, alt_baro: f.alt, alt_geom: f.alt, gs: f.gs, track: f.track, baro_rate: f.vs ?? 0, geom_rate: f.vs ?? 0, pos_at: pos, src: 'test', route: f.from ? { origin: end(f.from), destination: end(f.to), airline: f.airline } : null };
}
// An invented airport.
const end = (id: string, hdg: number, dx: number, dy: number) => ({ id, hdg, lat: HOME.lat + 0.14 + dy, lon: HOME.lon + 0.12 + dx });
const FIELD = { icao: 'XTAL', iata: 'TAL', code: 'TAL', name: 'Talstadt', city: 'Talstadt', lat: HOME.lat + 0.14, lon: HOME.lon + 0.12, runways: [end('15', 150, -0.012, 0.014), end('33', 330, 0.012, -0.014)], landing: [{ id: '15' }], departing: [], metar: { wdir: 160, wspd: 8 } };
// Invented streets, a river and towns as a MapLibre style, light and dark.
function streets(dark: boolean) {
  const line = (pts: number[][], kind: string) => ({ type: 'Feature', properties: { kind }, geometry: { type: 'LineString', coordinates: pts.map(([x, y]) => [HOME.lon + x, HOME.lat + y]) } });
  const wave = (a: number, amp: number, off: number, kind: string) => line(Array.from({ length: 60 }, (_, i) => { const t = (i - 30) / 45, s = off + amp * Math.sin(i / 5 + off * 30); return [t * Math.cos(a) - s * Math.sin(a), (t * Math.sin(a) + s * Math.cos(a)) * 0.7]; }), kind);
  const features = [wave(1.1, 0.03, 0.02, 'river'), ...[0, 0.6, 1.4, 2.1, 2.7].map((a, i) => wave(a, 0.01, (i - 2) * 0.03, 'main')), ...Array.from({ length: 46 }, (_, i) => wave(i * 0.41, 0.006, ((i * 37) % 60) / 100 - 0.3, 'street'))];
  const towns = [['Talstadt', 0.02, 0.03], ['Linden', -0.15, 0.13], ['Hohenau', 0.18, 0.04], ['Westfeld', -0.14, -0.09], ['Seedorf', 0.12, -0.12]].map(([name, x, y]) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: [HOME.lon + +x, HOME.lat + +y] } }));
  const ink = dark ? ['#1b2027', '#33404b', '#4a5663', '#163245', '#8b95a3'] : ['#eceef0', '#d5dadf', '#ffffff', '#b9d2e2', '#6b7480'];
  const ways = (id: string, color: string, width: number) => ({ id, type: 'line', source: 'ways', filter: ['==', 'kind', id], paint: { 'line-color': color, 'line-width': width } });
  return { version: 8, sources: { ways: { type: 'geojson', attribution: '<a href="https://openfreemap.example/">OpenFreeMap</a> <a href="https://openmaptiles.example/">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', data: { type: 'FeatureCollection', features } }, towns: { type: 'geojson', data: { type: 'FeatureCollection', features: towns } } },
    layers: [{ id: 'ground', type: 'background', paint: { 'background-color': ink[0] } }, ways('street', ink[1], 1), ways('main', ink[2], 2.5), ways('river', ink[3], 9), { id: 'towns', type: 'symbol', source: 'towns', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12 }, paint: { 'text-color': ink[4] } }] };
}

// Hills in rows behind each other round a valley, as Terrarium tiles.
const height = (lat: number, lon: number) => {
  const x = (lon - HOME.lon) * 76500, y = (lat - HOME.lat) * 111195, r = Math.hypot(x, y) / 1000, a = Math.atan2(x, y);
  const rough = Math.sin(x / 2300 + 1.3) * Math.cos(y / 1900) + 0.5 * Math.sin(x / 900 + y / 1100) + 0.25 * Math.sin(x / 410 - y / 330);
  const rise = Math.max(0, 1 - Math.exp(-Math.max(0, r - 1.5) / 9));
  return 500 + rise * (700 + 420 * Math.sin(a * 3 + r / 7) + 330 * rough) + 260 * rise * Math.min(1, r / 40) * (1 + Math.sin(a * 5));
};
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type: string, data: Buffer) => { const b = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4), e = Buffer.alloc(4); n.writeUInt32BE(data.length); e.writeUInt32BE(crc(b)); return Buffer.concat([n, b, e]); };
function tile(z: number, x: number, y: number) {
  const N = 256, raw = Buffer.alloc(N * (N * 3 + 1)), n = 2 ** z;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const lon = ((x + (i + 0.5) / N) / n) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + (j + 0.5) / N)) / n))) * 180) / Math.PI;
    const v = height(lat, lon) + 32768, o = j * (N * 3 + 1) + 1 + i * 3;
    raw[o] = v >> 8; raw[o + 1] = v & 255; raw[o + 2] = (v % 1) * 256;
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(N, 0); head.writeUInt32BE(N, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

const sightings = new Map<string, any>();
// What the logbook starts with on /test/set?log=1, seen this evening: at home, away, and nobody knows where.
// log=2: more of them, at other hours of the day.
function fillLog(more: boolean) {
  const t = now(), at = (min: number) => t - min * 60000;
  const rows: [number, number, string, any][] = [[50, 0, 'IBE631', { kind: 'home' }], [68, 1, 'SWR22Q', { kind: 'away', lat: 46.515, lon: 7.522 }], [81, 2, 'KLM1951', undefined], [1500, 4, 'DLH9AB', { kind: 'home' }], [1512, 1, 'SWR22Q', { kind: 'home' }]];
  if (more) rows.push([52, 3, 'AUA45F', { kind: 'home' }], [51, 5, 'HBKXA', { kind: 'home' }], [3180, 2, 'KLM1951', { kind: 'home' }], [3195, 0, 'IBE631', { kind: 'home' }], [3230, 3, 'AUA45F', { kind: 'home' }], [4900, 5, 'HBKXA', { kind: 'away', lat: 46.515, lon: 7.522 }]);
  rows.forEach(([min, i, cs, place], n) => {
    const f = FLIGHTS[i], e = { id: `log${n}`, hex: `b0000${n}`, at: at(min), callsign: cs, registration: f.reg, type: f.t, aircraft: null, airline: f.airline ?? null, origin: f.from?.[0] ?? null, destination: f.to?.[0] ?? null, originCity: f.from?.[1] ?? null, destinationCity: f.to?.[1] ?? null, leg: f.from && f.to ? `${f.from[0]} → ${f.to[0]}` : null, ...(place && { place }) };
    sightings.set(e.id, e);
  });
}
// What passed over home before, invented: a few flights a day, the newest first.
const PASSED = [[2, 6], [1, 12], [0, 17]].map(([n, min], k) => ({ f: FLIGHTS[n], i: 60 + k, ago: min * 60000 })).concat(Array.from({ length: 40 }, (_, i) => { const f = FLIGHTS[(i * 5) % FLIGHTS.length]; return { f, i, ago: 23 * 60000 + i * 97 * 60000 }; }));
function history(u: URL) {
  const since = +(u.searchParams.get('since') ?? 0), until = +(u.searchParams.get('until') ?? Infinity);
  return PASSED.map(({ f, i, ago }) => { const at = scene.start - ago; return { at, firstAt: at - 90000, lastAt: at + 90000, hex: i ? `c${String(i).padStart(5, '0')}` : f.hex, callsign: f.cs, registration: f.reg, type: f.t, model: f.desc, airline: f.airline ?? null, origin: f.from?.[0] ?? null, destination: f.to?.[0] ?? null, originCity: f.from?.[1] ?? null, destinationCity: f.to?.[1] ?? null, dist: 3000 + i * 700, elev: 60 - (i % 60), maxElev: (i % 60) % 5 === 3 ? null : 61 - (i % 60), alt: f.alt * FT, bearing: (i * 67) % 360, src: 'test', own: true }; }).filter((p) => p.at >= since && p.at < until);
}
let version = 0;
const stream = createStream({ current: () => { const { airports, ...rest } = aircraft(); return { version: ++version, aircraft: JSON.stringify(rest), airports: JSON.stringify(airports) }; }, minIntervalMs: 1000 } as any) as any;
setInterval(() => { if (!scene.offline) stream.changed(); }, 1000);
const server = Bun.serve({
  port: PORT, hostname: '127.0.0.1', idleTimeout: 0,
  async fetch(req) {
    const u = new URL(req.url), p = u.pathname;
    if (p === '/test/set') {
      Object.assign(scene, { air: true, streets: true, evening: false, busy: false, freeze: 0, offline: false, quiet: false, crowd: false, doubt: false, stale: 0, late: 0, hills: true, hour: 20.633 }, Object.fromEntries([...u.searchParams].map(([k, v]) => [k, k === 'hour' || k === 'stale' || k === 'freeze' || k === 'late' ? +v : k === 'hills' || k === 'streets' || k === 'air' ? v !== '0' : v === '1'])));
      sightings.clear(); reset();
      if (u.searchParams.has('log')) fillLog(u.searchParams.get('log') === '2');
      return Response.json(scene);
    }
    // Where one flight is in home's sky right now, for the shots that point at it.
    if (p === '/test/where') { const a = aircraft().ac.find((x) => x.flight === u.searchParams.get('cs')); if (!a) return Response.json(null); const d = distance(HOME, a); return Response.json({ heading: bearing(HOME, a), pitch: (Math.atan2(a.alt_geom * FT - 511 - (d * d) / 14.9e6, d) * 180) / Math.PI }); }
    if (p.startsWith('/api/') && scene.offline) return new Response(null, { status: 502 });
    if (p === '/api/config') return Response.json({ location: { ...HOME, alt: null, eyeHeightM: 11 }, radiusNm: 60, nearHomeNm: 15, blocked: [[100, 160, 14]], elevation: { url: `http://127.0.0.1:${PORT}/tiles/{z}/{x}/{y}.png`, maximumLevel: 12, tileSize: 256, datum: 'geoid' }, map: { style: `http://127.0.0.1:${PORT}/map/light.json`, darkStyle: `http://127.0.0.1:${PORT}/map/dark.json` }, timeZone: 'Europe/Zurich', airports: [] });
    if (p.startsWith('/map/')) return scene.streets ? Response.json(streets(p.includes('dark'))) : new Response(null, { status: 503 });
    if (p === '/maplibre-gl.js') return new Response(Bun.file(new URL('../../node_modules/maplibre-gl/dist/maplibre-gl.js', import.meta.url).pathname));
    if (p === '/api/stream') return stream.connect(req, new Headers());
    if (p === '/api/aircraft') return Response.json(aircraft());
    // Its photo's address does not exist: test/shots.ts answers for it.
    if (p.startsWith('/api/flight/')) { const f = flying().find((x) => x.hex === p.slice(12)); if (scene.late) await Bun.sleep(scene.late * 1000); return Response.json({ hex: p.slice(12), status: f ? 'ok' : 'none', aircraft: f ? { registration: f.reg, icaoType: f.t, manufacturer: f.maker ?? f.desc.split(' ')[0].replace(/^(.)(.*)$/, (_, a, b) => a + b.toLowerCase()), photo: /^C/.test(f.t) || f.hex === 'a00008' ? null : `https://photos.example/${f.reg}.svg` } : null }); }
    if (p.startsWith('/api/profile/')) return Response.json({ hex: p.slice(13), visits: { count: 4, first: now() - 40 * 86400000, last: now() - 2 * 86400000 } });
    if (p === '/api/history') return Response.json({ passes: history(u), today: 12 });
    if (p === '/api/upper-air') return scene.air ? Response.json({ status: 'ok', source: 'Open-Meteo', at: now(), stale: false, hours: [0, 1, 2, 3].map((h) => ({ t: Math.floor(scene.start / 3600000) * 3600000 + h * 3600000, levels: [{ hPa: 300, tempC: -44, rh: 40, heightM: 9300 }, { hPa: 250, tempC: -54, rh: h > 1 ? 30 : 68, heightM: 10500 }, { hPa: 200, tempC: -58, rh: 20, heightM: 11900 }] })) }) : new Response(null, { status: 404 });
    // An alert about the first flight, and one from an hour ago.
    if (p.startsWith('/api/alerts/')) { const id = p.slice(12), f = FLIGHTS[0], best = scene.start + (id === 'pass-old' ? -3600000 : f.at * 1000); return /^pass-(1|old)$/.test(id) ? Response.json({ id, hex: f.hex, name: 'Iberia A319', callsign: f.cs, registration: f.reg, type: f.t, airline: f.airline, origin: 'MAD', destination: 'ZRH', originCity: 'Madrid', destinationCity: 'Zurich', startAt: best - 240000, bestAt: best, endAt: best + 200000, bearing: 225, elevation: 40 }) : new Response(null, { status: 404 }); }
    if (p === '/api/stats') return Response.json({ totals: { today: 12, since: scene.start - 3 * 86400000, passes: 60 }, types: [['A20N', 9], ['BCS3', 8], ['A333', 5], ['B77W', 3], ['A388', 1], ['J328', 1], ['C172', 1]].map(([type, n]) => ({ type, model: type === 'J328' ? 'Dornier Do 328 Jet 310' : null, n })), airlines: [] });
    if (p === '/api/sightings') return Response.json([...sightings.values()].sort((a, b) => b.at - a.at));
    if (p.startsWith('/api/sightings/')) {
      const id = p.split('/')[3];
      if (req.method === 'PUT') { const e = { ...((await req.json()) as object), id }; sightings.set(id, e); return Response.json(e); }
      if (p.endsWith('/place')) delete sightings.get(id)?.place; else sightings.delete(id);
      return new Response(null, { status: 204 });
    }
    const m = /^\/tiles\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(p);
    if (m) return scene.hills ? new Response(tile(+m[1], +m[2], +m[3])) : new Response(null, { status: 500 });
    if (p.includes('..')) return new Response(null, { status: 404 });
    const file = Bun.file(p === '/canvaskit.wasm' ? new URL('../node_modules/canvaskit-wasm/bin/full/canvaskit.wasm', import.meta.url).pathname : ROOT + (p === '/' ? '/index.html' : p.replace(/(plane-\w+\.\w+)\.png$/, '$1@3x.png')));
    return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 });
  },
});
console.log(`fixture on ${server.url}`);
