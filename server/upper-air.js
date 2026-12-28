// Upper air weather for the contrail outlook (core/sky-conditions.js): temperature and humidity
// at cruise heights for home, from Open-Meteo, keyless. Off unless config.json has "upperAir":
// true (or { "url": ... } for a self-hosted Open-Meteo), because it sends home's position to
// someone else. Even then only home, rounded to a 0.25° grid (about 25 km), never where a
// device stands. One forecast is kept, fetched again hourly, and the last good one is served
// for a few hours while the service is down.

export const LEVELS = [300, 250, 200]; // hPa: about 9, 10.4 and 11.8 km, where airliners cruise
const STANDARD_M = { 300: 9160, 250: 10360, 200: 11780 }; // standard atmosphere, when the height is missing
const DEFAULT_URL = 'https://api.open-meteo.com/v1/forecast';
const GRID = 0.25, FRESH_MS = 3600000, STALE_MS = 6 * 3600000, RETRY_MS = 10 * 60000, AHEAD_MS = 18 * 3600000;

// config.json's upperAir -> { url } or null (off). Only true, or { url } with an http(s) URL,
// turns it on. Anything else, an empty object included, leaves it off, with a warning.
export function upperAirOptions(raw, warn = console.warn) {
  if (raw == null || raw === false) return null;
  if (raw === true) return { url: DEFAULT_URL };
  if (typeof raw?.url === 'string' && /^https?:\/\/\S+$/.test(raw.url)) return { url: raw.url };
  warn('config: upperAir must be true, false or { "url": "https://..." }; the contrail outlook stays off');
  return null;
}

export const gridOf = ({ lat, lon }) => ({ lat: Math.round(lat / GRID) * GRID, lon: Math.round(lon / GRID) * GRID });

// Open-Meteo's hourly answer -> [{ t, levels: [{ hPa, tempC, rh, heightM }] }] from an hour ago
// to AHEAD_MS on. Levels without temperature or humidity are left out.
export function parseForecast(body, now) {
  const h = body?.hourly;
  if (!Array.isArray(h?.time)) throw new Error('upper air: unexpected answer');
  const hours = [];
  h.time.forEach((s, i) => {
    const t = s * 1000;
    if (t < now - 3600000 || t > now + AHEAD_MS) return;
    const levels = LEVELS.map((p) => {
      const z = h[`geopotential_height_${p}hPa`]?.[i];
      return { hPa: p, tempC: h[`temperature_${p}hPa`]?.[i], rh: h[`relative_humidity_${p}hPa`]?.[i], heightM: Number.isFinite(z) ? z : STANDARD_M[p] };
    }).filter((l) => Number.isFinite(l.tempC) && Number.isFinite(l.rh));
    if (levels.length) hours.push({ t, levels });
  });
  return hours;
}

// get() -> { status: 'off' } | { status: 'unavailable' } | { status: 'ok', source, at, stale, hours }
export function createUpperAir(options, location, { fetch = globalThis.fetch, now = Date.now, log = console.warn } = {}) {
  let cache = null, failedAt = -Infinity, pending = null, lastError = null;
  const at = options && gridOf(location);

  async function pull() {
    const q = new URLSearchParams({
      latitude: at.lat, longitude: at.lon, forecast_days: '2', timeformat: 'unixtime',
      hourly: LEVELS.flatMap((p) => [`temperature_${p}hPa`, `relative_humidity_${p}hPa`, `geopotential_height_${p}hPa`]).join(','),
    });
    try {
      const res = await fetch(`${options.url}?${q}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`upper air: ${res.status}`);
      cache = { at: now(), hours: parseForecast(await res.json(), now()) };
      lastError = null;
    } catch (e) {
      failedAt = now();
      if (e.message !== lastError) log(e.message); // once, not every retry
      lastError = e.message;
    }
  }

  async function get() {
    if (!options) return { status: 'off' };
    if (!(cache && now() - cache.at < FRESH_MS) && !pending && now() - failedAt >= RETRY_MS) {
      pending = pull().finally(() => { pending = null; });
    }
    if (pending && !cache) await pending;
    const age = cache ? now() - cache.at : Infinity;
    if (age >= STALE_MS) return { status: 'unavailable' };
    const since = now() - 3600000;
    return { status: 'ok', source: 'Open-Meteo', at: cache.at, stale: age >= FRESH_MS, hours: cache.hours.filter((h) => h.t >= since) };
  }

  return { get };
}

// The route for server/app.js: GET /api/upper-air.
export const upperAirRoute = (upperAir) => ['GET', /^\/api\/upper-air$/, async (_, headers) => {
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(await upperAir.get()), { headers });
}];
