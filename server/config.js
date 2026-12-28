// Runtime configuration: where home is, where the hills on the horizon come from, what the map
// shows, which airports to watch and where the aircraft come from.
// Read once by the server from config.json (or PLANE_GAZING_CONFIG), with env overrides for the
// basics, checked here so a typo fails at startup with a clear message instead of a blank globe.
// The browser gets the part it needs from GET /api/config (publicConfig).
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isObj } from '../core/check.js';
import { readApnsKey } from './apns.js';
import { ALERT_CHOICES, ALERT_RANGES, alertDefaults } from './devices.js';

const ROOT = resolve(import.meta.dirname, '..');

// Used for anything config.json leaves out. Keyless, worldwide layers only; config.example.json
// spells the same thing out.
export const DEFAULTS = {
  // Zurich main station. The ground height comes from the elevation tiles; eyeHeightM above it.
  location: { lat: 47.3779, lon: 8.5403, eyeHeightM: 1.7 },
  radiusNm: 60,
  upperAir: false, // opt in to pressure-level weather for the home station
  blocked: [],
  // The hills on the horizon, worked out once in the browser and kept there. Mapterhorn: worldwide
  // 512 px Terrarium tiles to z12, heights above sea level. null: a flat horizon.
  elevation: {
    url: 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp',
    tileSize: 512,
    maximumLevel: 12,
    datum: 'geoid',
    credit: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
  },
  // The map behind the planes: MapLibre style URLs, by day and after dusk (OpenFreeMap, keyless,
  // OpenStreetMap data). null: no basemap, the planes on a plain background.
  map: {
    style: 'https://tiles.openfreemap.org/styles/positron',
    darkStyle: 'https://tiles.openfreemap.org/styles/dark',
  },
  airports: { auto: true }, // nearby airports from OurAirports, see AUTO_AIRPORTS
  dataDir: 'data', // downloaded airport data and the store (server/store.js); relative to the project root
  sources: [{ kind: 'adsb-api' }], // adsb.lol
  // Passes recorded by the server: closest approach within passKm, at least minElevDeg up there
  // (the panel's defaults), kept for retainDays (null: forever, a pass is a ~200 byte row).
  history: { passKm: 8, minElevDeg: 10, retainDays: null },
  // Routes and aircraft details (adsbdb); url null turns lookups off.
  lookup: { url: 'https://api.adsbdb.com/v0', delayMs: 500, timeoutMs: 8000 },
  // Home's time zone, for the alerts' quiet hours and clock times. null: the server's own.
  timeZone: null,
  // Alerts on the phone app, through Apple: { keyFile, keyId, teamId, bundleId }. null: none.
  apns: null,
  // Alerts to the web app, through the browsers' push services. contact: how those can reach whoever
  // runs the server, a mailto: or https: address. null: none.
  webPush: { contact: 'mailto:admin@example.com' },
};

// Aircraft source kinds (server/sources/) and their defaults. The list order in config.json is
// the priority when two sources report the same position time.
export const SOURCE_KINDS = {
  // Your own receiver: readsb, tar1090, dump1090-fa or ultrafeeder aircraft.json, over HTTP or from disk.
  // whenIdle: keep polling while no browser is open ('poll') or wait for one ('pause').
  readsb: { intervalMs: 1000, own: true, whenIdle: 'poll' },
  // A readsb-style public API with /point/{lat}/{lon}/{nm}. adsb.lol rate-limits at roughly one
  // request per 5-6 s per IP, hence 10 s. Community services meant for personal use: paused while
  // nobody is watching. apiKey, if set, is sent as x-api-key.
  'adsb-api': { intervalMs: 10000, own: false, url: 'https://api.adsb.lol/v2', whenIdle: 'pause' },
};

// What "airports": "auto" (or { "auto": true, ... }) picks: airports of these OurAirports types
// within maxDistanceNm of home, at most max of them (server/ourairports.js).
export const AUTO_AIRPORTS = { maxDistanceNm: 40, types: ['large_airport', 'medium_airport'], max: 4 };
const AIRPORT_TYPES = ['large_airport', 'medium_airport', 'small_airport'];

export class ConfigError extends Error {}

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const httpUrl = (v) => typeof v === 'string' && /^https?:\/\/\S+$/.test(v);
function tcpUrl(v) {
  if (typeof v !== 'string' || !/^tcp:\/\/\S+$/.test(v)) return false;
  try {
    const u = new URL(v), p = Number(u.port);
    return u.protocol === 'tcp:' && !!u.hostname && Number.isInteger(p) && p >= 1 && p <= 65535 && (u.pathname === '' || u.pathname === '/');
  } catch { return false; }
}

// The 3D world's map keys from before the sky view. Still accepted, so an old config.json keeps
// working; ignored with one line in the log (a terrarium map.terrain becomes `elevation`).
const OLD_MAP_KEYS = ['baseImagery', 'imagery', 'terrain', 'buildings'];

// Checks and fills in defaults; collects every problem so one run shows them all. Notes about
// obsolete settings go to `warnings`.
export function validateConfig(raw, where = 'config', warnings = []) {
  const errors = [];
  const fail = (path, msg) => errors.push(`${path} ${msg}`);
  if (!isObj(raw)) throw new ConfigError(`${where}: must be a JSON object`);
  const c = { ...DEFAULTS, ...raw };
  delete c.warnings;
  if (raw.map != null && !isObj(raw.map)) fail('map', 'must be an object');
  const oldMap = isObj(raw.map) ? OLD_MAP_KEYS.filter((k) => k in raw.map) : [];
  if (oldMap.length) {
    const t = raw.map.terrain;
    const keep = raw.elevation === undefined && isObj(t) && t.type === 'terrarium';
    if (keep) c.elevation = t;
    else if (raw.elevation === undefined && t === null) c.elevation = null;
    warnings.push(`map.${oldMap.join(', map.')} ${oldMap.length > 1 ? 'are' : 'is'} from the 3D view and no longer used${keep ? ' (map.terrain is used as elevation)' : ''}; see "elevation" and "map" in docs/settings.md`);
  }
  const map = isObj(raw.map) ? Object.fromEntries(Object.entries(raw.map).filter(([k]) => !OLD_MAP_KEYS.includes(k))) : {};
  // A style of your own is used day and night unless you also give a dark one.
  c.map = raw.map === null ? { style: null, darkStyle: null }
    : { ...DEFAULTS.map, ...(map.style !== undefined && map.darkStyle === undefined && { darkStyle: map.style }), ...map };

  const loc = c.location;
  if (!isObj(loc)) fail('location', 'must be an object with lat and lon');
  else {
    if (!num(loc.lat) || Math.abs(loc.lat) > 90) fail('location.lat', 'must be a number from -90 to 90');
    if (!num(loc.lon) || Math.abs(loc.lon) > 180) fail('location.lon', 'must be a number from -180 to 180');
    if (loc.alt != null && !num(loc.alt)) fail('location.alt', 'must be a number (metres above sea level), or left out to take it from the elevation tiles');
    const eye = loc.eyeHeightM ?? DEFAULTS.location.eyeHeightM;
    if (!num(eye) || eye < 0 || eye > 500) fail('location.eyeHeightM', 'must be the height of your eye above the ground in metres, 0 to 500 (a balcony: the floor height plus 1.7)');
    // alt: 0 when unknown, for the server's elevation angles; altGiven says whether to trust it.
    c.location = { lat: loc.lat, lon: loc.lon, alt: loc.alt ?? 0, altGiven: loc.alt != null, eyeHeightM: eye };
  }
  // adsb.lol and friends cap the point query at 250 nm.
  if (!num(c.radiusNm) || c.radiusNm <= 0 || c.radiusNm > 250) fail('radiusNm', 'must be a number above 0 and at most 250');

  if (!Array.isArray(c.blocked)) fail('blocked', 'must be a list of [fromDeg, toDeg, belowDeg]');
  else c.blocked.forEach((b, i) => {
    if (!Array.isArray(b) || b.length !== 3 || !b.every(num) || b[0] < 0 || b[0] > 360 || b[1] < 0 || b[1] > 360 || b[2] < 0 || b[2] > 90) {
      fail(`blocked[${i}]`, 'must be [fromDeg, toDeg, belowDeg] with bearings 0-360 and elevation 0-90');
    }
  });

  if (c.elevation !== null) c.elevation = validateElevation(c.elevation, fail);
  for (const k of ['style', 'darkStyle']) if (c.map[k] !== null && !httpUrl(c.map[k])) fail(`map.${k}`, 'must be the http(s) URL of a MapLibre style, or null');
  for (const k of Object.keys(c.map)) if (!['style', 'darkStyle'].includes(k)) fail(`map.${k}`, 'is not an option (style, darkStyle)');

  c.airports = validateAirports(c.airports, fail);
  if (typeof c.dataDir !== 'string' || !c.dataDir) fail('dataDir', 'must be a directory path');
  else c.dataDir = resolve(ROOT, c.dataDir);

  c.sources = validateSources(c.sources, fail);
  c.simulated = c.sources.some((s) => s?.simulated === true);

  if (raw.history != null && !isObj(raw.history)) fail('history', 'must be an object');
  const h = c.history = { ...DEFAULTS.history, ...raw.history };
  if (!num(h.passKm) || h.passKm <= 0 || h.passKm > 50) fail('history.passKm', 'must be a number of km above 0 and at most 50');
  if (!num(h.minElevDeg) || h.minElevDeg < 0 || h.minElevDeg > 90) fail('history.minElevDeg', 'must be a number from 0 to 90');
  if (h.retainDays !== null && !(num(h.retainDays) && h.retainDays > 0)) fail('history.retainDays', 'must be a number of days or null (keep forever)');
  if (raw.lookup != null && !isObj(raw.lookup)) fail('lookup', 'must be an object');
  const lk = c.lookup = { ...DEFAULTS.lookup, ...raw.lookup };
  if (lk.url !== null && !httpUrl(lk.url)) fail('lookup.url', 'must be an http(s) URL or null');
  if (!(Number.isInteger(lk.delayMs) && lk.delayMs >= 0)) fail('lookup.delayMs', 'must be a whole number of milliseconds');
  if (!(Number.isInteger(lk.timeoutMs) && lk.timeoutMs >= 500)) fail('lookup.timeoutMs', 'must be a whole number of milliseconds, at least 500');

  c.timeZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone;
  try { if (!/^[A-Za-z]/.test(c.timeZone)) throw 0; new Intl.DateTimeFormat('en', { timeZone: c.timeZone }); } catch { fail('timeZone', 'must be an IANA time zone such as Europe/Zurich, or null for the server\'s own'); }
  c.apns = validateApns(c.apns, fail);
  if (c.webPush !== null) {
    if (!isObj(c.webPush)) fail('webPush', 'must be an object or null');
    else {
      for (const k of Object.keys(c.webPush)) if (k !== 'contact') fail(`webPush.${k}`, 'is not an option (contact)');
      c.webPush = { ...DEFAULTS.webPush, ...c.webPush };
      const { contact } = c.webPush; // Apple refuses spaces and angle brackets
      if (!/^mailto:[^\s<>@]+@[^\s<>@]+$/.test(contact) && !(httpUrl(contact) && /^https:[^\s<>]+$/.test(contact))) fail('webPush.contact', 'must be a mailto: or https: address');
    }
  }

  if (errors.length) throw new ConfigError(`${where} is invalid:\n  - ${errors.join('\n  - ')}`);
  return c;
}

// Which heights an elevation source has: 'geoid' (above sea level, EGM2008; core/geoid.js adds the
// difference) or 'ellipsoid' (WGS84, what ADS-B alt_geom is).
const DATUMS = ['ellipsoid', 'geoid'];

// An XYZ template of Terrarium-encoded elevation tiles.
function validateElevation(t, fail) {
  const path = 'elevation';
  if (!isObj(t) || !httpUrl(t.url)) return fail(path, 'must be an object with an http(s) url, or null'), t;
  if (t.type != null && t.type !== 'terrarium') fail(`${path}.type`, 'must be "terrarium" (the only kind of elevation tiles read)');
  const out = { url: t.url, tileSize: t.tileSize ?? 256, maximumLevel: t.maximumLevel ?? 12, datum: t.datum ?? 'geoid', credit: t.credit ?? null };
  if (!['{z}', '{x}', '{y}'].every((k) => t.url.includes(k))) fail(`${path}.url`, 'must contain {z}, {x} and {y}');
  if (![256, 512].includes(out.tileSize)) fail(`${path}.tileSize`, 'must be 256 or 512 (pixels)');
  if (!(Number.isInteger(out.maximumLevel) && out.maximumLevel >= 0 && out.maximumLevel <= 20)) fail(`${path}.maximumLevel`, 'must be an integer from 0 to 20 (the deepest zoom level with tiles)');
  if (!DATUMS.includes(out.datum)) fail(`${path}.datum`, `must be one of: ${DATUMS.join(', ')}`);
  if (out.credit != null && typeof out.credit !== 'string') fail(`${path}.credit`, 'must be a string');
  return out;
}

// Normalized to { auto: null | { maxDistanceNm, types, max }, list }. A list of airports is used as
// written; "auto" finds them in OurAirports data, and list holds the overrides for that.
function validateAirports(v, fail) {
  if (Array.isArray(v)) return { auto: null, list: v.map((ap, i) => validateAirport(ap, `airports[${i}]`, fail)) };
  if (v === 'auto') v = { auto: true };
  if (!isObj(v) || v.auto !== true) return fail('airports', 'must be "auto", { "auto": true, ... } or a list of airports'), { auto: null, list: [] };
  for (const k of Object.keys(v)) if (!['auto', 'overrides', ...Object.keys(AUTO_AIRPORTS)].includes(k)) fail(`airports.${k}`, 'is not an option (auto, maxDistanceNm, types, max, overrides)');
  const auto = { ...AUTO_AIRPORTS };
  for (const k of Object.keys(AUTO_AIRPORTS)) if (v[k] !== undefined) auto[k] = v[k];
  if (!num(auto.maxDistanceNm) || auto.maxDistanceNm <= 0 || auto.maxDistanceNm > 250) fail('airports.maxDistanceNm', 'must be a number above 0 and at most 250');
  if (!Array.isArray(auto.types) || !auto.types.length || auto.types.some((t) => !AIRPORT_TYPES.includes(t))) fail('airports.types', `must list some of: ${AIRPORT_TYPES.join(', ')}`);
  if (!(Number.isInteger(auto.max) && auto.max >= 1 && auto.max <= 10)) fail('airports.max', 'must be a whole number from 1 to 10');
  const overrides = v.overrides ?? [];
  if (!Array.isArray(overrides)) return fail('airports.overrides', 'must be a list'), { auto, list: [] };
  const list = overrides.map((ap, i) => validateAirport(ap, `airports.overrides[${i}]`, fail, true));
  const seen = new Set();
  for (const [i, ap] of list.entries()) if (seen.has(ap?.icao)) fail(`airports.overrides[${i}].icao`, `"${ap.icao}" is listed twice`); else seen.add(ap?.icao);
  return { auto, list };
}

// Runway thresholds and true headings per runway end, e.g. from OurAirports runways.csv. An
// override (partial) needs only the icao; whatever else it gives replaces what the data says.
function validateAirport(ap, path, fail, partial = false) {
  if (!isObj(ap)) return fail(path, 'must be an object'), ap;
  if (typeof ap.icao !== 'string' || !/^[A-Z0-9]{3,4}$/.test(ap.icao)) fail(`${path}.icao`, 'must be an ICAO code like "LSZH"');
  if (!(partial && ap.name === undefined) && (typeof ap.name !== 'string' || !ap.name)) fail(`${path}.name`, 'must be a name');
  if (!(partial && ap.elevFt === undefined) && !num(ap.elevFt)) fail(`${path}.elevFt`, 'must be the field elevation in feet');
  if (partial && ap.runways === undefined) {
    if (ap.landingOptions !== undefined && !(Array.isArray(ap.landingOptions) && ap.landingOptions.every((id) => typeof id === 'string'))) fail(`${path}.landingOptions`, 'must list runway ids');
    if (ap.concepts !== undefined && !isObj(ap.concepts)) fail(`${path}.concepts`, 'must map runway ids to names');
    return ap;
  }
  const runways = Array.isArray(ap.runways) ? ap.runways : [];
  if (!runways.length) fail(`${path}.runways`, 'must list the runway ends');
  runways.forEach((r, j) => {
    if (!isObj(r) || typeof r.id !== 'string' || !num(r.lat) || !num(r.lon) || !num(r.hdg) || r.hdg < 0 || r.hdg > 360) {
      fail(`${path}.runways[${j}]`, 'must be { id: "14", lat, lon, hdg } (threshold position, true heading)');
    }
  });
  const ids = new Set(runways.map((r) => r?.id));
  const landingOptions = ap.landingOptions ?? [...ids];
  if (!Array.isArray(landingOptions) || landingOptions.some((id) => !ids.has(id))) fail(`${path}.landingOptions`, 'must list runway ids from runways');
  const concepts = ap.concepts ?? {};
  if (!isObj(concepts)) fail(`${path}.concepts`, 'must map runway ids to names');
  return { ...ap, landingOptions, concepts };
}

// The key comes from the Apple developer account (Keys, Apple Push Notifications service).
const APNS_KEYS = ['keyFile', 'keyId', 'teamId', 'bundleId'];
function validateApns(v, fail) {
  if (v == null) return null;
  if (!isObj(v)) return fail('apns', 'must be an object or null'), null;
  for (const k of Object.keys(v)) if (!APNS_KEYS.includes(k)) fail(`apns.${k}`, `is not an option (${APNS_KEYS.join(', ')})`);
  if (typeof v.keyFile !== 'string' || !v.keyFile) fail('apns.keyFile', 'must be the path of the .p8 key (or set APNS_KEY_FILE)');
  for (const k of ['keyId', 'teamId']) if (typeof v[k] !== 'string' || !/^[A-Z0-9]{10}$/.test(v[k])) fail(`apns.${k}`, 'must be the ten letters and digits Apple gave it');
  if (typeof v.bundleId !== 'string' || !/^[A-Za-z0-9.-]{1,155}$/.test(v.bundleId)) fail('apns.bundleId', 'must be the bundle id of the app');
  return { keyFile: typeof v.keyFile === 'string' ? resolve(ROOT, v.keyFile) : null, keyId: v.keyId, teamId: v.teamId, bundleId: v.bundleId };
}

function validateSources(list, fail) {
  if (!Array.isArray(list) || !list.length) return fail('sources', 'must list at least one aircraft source'), [];
  const ids = new Set();
  return list.map((s, i) => {
    const path = `sources[${i}]`;
    if (!isObj(s) || !Object.hasOwn(SOURCE_KINDS, s.kind)) return fail(`${path}.kind`, `must be one of: ${Object.keys(SOURCE_KINDS).join(', ')}`), s;
    const out = { ...SOURCE_KINDS[s.kind], ...s };
    if (s.kind === 'readsb') {
      if ((s.url == null) === (s.path == null)) fail(path, 'needs either url (http) or path (a local aircraft.json)');
      else if (s.url != null && !httpUrl(s.url)) fail(`${path}.url`, 'must be an http(s) URL');
      else if (s.path != null && (typeof s.path !== 'string' || !s.path)) fail(`${path}.path`, 'must be a file path');
      if (s.stats != null && typeof s.stats !== 'boolean' && typeof s.stats !== 'string') fail(`${path}.stats`, 'must be true, false, or the URL or path of stats.json');
      if (s.frames != null && !tcpUrl(s.frames)) fail(`${path}.frames`, 'must be a tcp://host:port address');
    } else {
      if (!httpUrl(out.url)) fail(`${path}.url`, 'must be an http(s) URL');
      if (s.frames != null) fail(`${path}.frames`, 'is only for readsb sources');
    }
    if (!(Number.isInteger(out.intervalMs) && out.intervalMs >= 500)) fail(`${path}.intervalMs`, 'must be a whole number of milliseconds, at least 500');
    if (typeof out.own !== 'boolean') fail(`${path}.own`, 'must be true or false');
    if (out.simulated != null && typeof out.simulated !== 'boolean') fail(`${path}.simulated`, 'must be true or false');
    if (!['poll', 'pause'].includes(out.whenIdle)) fail(`${path}.whenIdle`, 'must be "poll" or "pause"');
    if (out.apiKey != null && (typeof out.apiKey !== 'string' || !out.apiKey)) fail(`${path}.apiKey`, 'must be a string');
    out.id = s.id ?? defaultId(out, ids);
    if (typeof out.id !== 'string' || !out.id) fail(`${path}.id`, 'must be a name');
    else if (ids.has(out.id)) fail(`${path}.id`, `"${out.id}" is used twice`);
    ids.add(out.id);
    return out;
  });
}

// "local" for a receiver, the API's host name otherwise ("adsb.lol" for https://api.adsb.lol/v2).
function defaultId(s, taken) {
  let base = s.kind === 'readsb' ? 'local' : s.kind;
  try { if (s.kind !== 'readsb') base = new URL(s.url).hostname.replace(/^api\./, ''); } catch {}
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

// The env vars from before sources were configurable: ADSB_LOCAL (a readsb/tar1090 base URL) adds
// your receiver, ADSB_UPSTREAM replaces the adsb.lol URL. Used only when config.json has no sources.
export function sourcesFromEnv(env) {
  return [
    ...(env.ADSB_LOCAL ? [{ kind: 'readsb', url: env.ADSB_LOCAL }] : []),
    { kind: 'adsb-api', ...(env.ADSB_UPSTREAM && { url: env.ADSB_UPSTREAM }) },
  ];
}

// Env overrides for the basics, handy in containers: HOME_LAT, HOME_LON, HOME_ALT, RADIUS_NM, DATA_DIR,
// and for the push key: APNS_KEY_FILE, APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID.
function applyEnv(raw, env) {
  const out = { ...raw };
  const read = (key) => {
    if (env[key] == null || env[key] === '') return undefined;
    const v = Number(env[key]);
    if (!Number.isFinite(v)) throw new ConfigError(`${key}=${env[key]} is not a number`);
    return v;
  };
  const lat = read('HOME_LAT'), lon = read('HOME_LON'), alt = read('HOME_ALT');
  if (lat !== undefined || lon !== undefined || alt !== undefined) {
    // A new place from env alone shouldn't inherit the example's height.
    const base = isObj(raw.location) ? raw.location : { lat: DEFAULTS.location.lat, lon: DEFAULTS.location.lon };
    out.location = { ...base, ...(lat !== undefined && { lat }), ...(lon !== undefined && { lon }), ...(alt !== undefined && { alt }) };
  }
  const r = read('RADIUS_NM');
  if (r !== undefined) out.radiusNm = r;
  // A packaged install keeps the code read-only: its state goes where DATA_DIR says.
  if (env.DATA_DIR) out.dataDir = env.DATA_DIR;
  const apns = Object.entries({ keyFile: env.APNS_KEY_FILE, keyId: env.APNS_KEY_ID, teamId: env.APNS_TEAM_ID, bundleId: env.APNS_BUNDLE_ID }).filter(([, v]) => v);
  if (apns.length) out.apns = { ...raw.apns, ...Object.fromEntries(apns) };
  return out;
}

// SIMULATE: the address of bench/receiver.js. Everything as configured, except that all planes come from
// there, nothing is looked up or sent to phones, and what is kept goes to a directory of its own.
function simulateFrames(url) {
  try {
    const u = new URL(url), port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
    if (u.hostname && Number.isInteger(port) && port >= 1 && port < 65535) return `tcp://${u.hostname}:${port + 1}`;
  } catch {}
  return undefined;
}
function simulate(raw, url) {
  const { apns, ...rest } = raw;
  const frames = simulateFrames(url);
  return { ...rest, lookup: { ...raw.lookup, url: null }, webPush: null, dataDir: join(raw.dataDir ?? DEFAULTS.dataDir, 'simulated'), sources: [
    { id: 'simulated', kind: 'readsb', url, ...(frames && { frames }), simulated: true },
    { id: 'simulated network', kind: 'adsb-api', url: `${url.replace(/\/+$/, '')}/v2`, simulated: true },
  ] };
}

// config.json in the project root by default, or the file PLANE_GAZING_CONFIG points at.
// Without either, the defaults: the app runs, centred on the example location.
export function loadConfig(env = process.env) {
  const path = env.PLANE_GAZING_CONFIG ? resolve(env.PLANE_GAZING_CONFIG) : resolve(ROOT, 'config.json');
  let raw = {};
  if (existsSync(path)) {
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new ConfigError(`${path}: ${e.message}`); }
  } else if (env.PLANE_GAZING_CONFIG) {
    throw new ConfigError(`PLANE_GAZING_CONFIG=${env.PLANE_GAZING_CONFIG}: no such file`);
  }
  const warnings = [];
  if (isObj(raw)) {
    raw = applyEnv(raw, env);
    if (raw.sources === undefined) raw.sources = sourcesFromEnv(env);
    else if (env.ADSB_LOCAL || env.ADSB_UPSTREAM) warnings.push('ADSB_LOCAL and ADSB_UPSTREAM are ignored: the config file lists its sources');
  }
  if (isObj(raw) && env.SIMULATE) raw = simulate(raw, env.SIMULATE);
  const config = validateConfig(raw, existsSync(path) ? path : 'config', warnings);
  if (config.apns) {
    try { config.apns.key = readApnsKey(config.apns.keyFile); } catch (e) { throw new ConfigError(`apns.keyFile: ${e.code ?? e.message}`); }
  }
  return { ...config, file: existsSync(path) ? path : null, warnings };
}

// Within this distance of home a place is served by home's feed, the browser working out the
// bearings from there; further away the server opens a feed around it (server/visits.js).
export const nearHomeNm = (c) => c.radiusNm / 4;

// What the browser needs: no source URLs or anything else server-side. airports: the ones in use
// now; found automatically they arrive later, with their runways, in the /api/aircraft snapshot.
// vapidPublicKey: server/web-push.js, null without web push.
export function publicConfig(c, airports = c.airports.auto ? [] : c.airports.list, vapidPublicKey = null) {
  return {
    location: { lat: c.location.lat, lon: c.location.lon, alt: c.location.altGiven ? c.location.alt : null, eyeHeightM: c.location.eyeHeightM },
    radiusNm: c.radiusNm, nearHomeNm: nearHomeNm(c), blocked: c.blocked, elevation: c.elevation, map: c.map,
    timeZone: c.timeZone,
    // Which alerts can be sent: to the iPhone app, and to the web app with the key it subscribes with.
    push: {
      apns: !!c.apns, web: !!vapidPublicKey, vapidPublicKey,
      alerts: { defaults: alertDefaults(c.timeZone), ranges: ALERT_RANGES, choices: ALERT_CHOICES },
    },
    simulated: !!c.simulated, // made-up planes: the app has to say so all the time
    // Still the example location: the app says so (and a location picker would start here).
    exampleLocation: c.location.lat === DEFAULTS.location.lat && c.location.lon === DEFAULTS.location.lon,
    airports: airports.map(({ icao, name, runways }) => ({ icao, name, runways })),
  };
}
