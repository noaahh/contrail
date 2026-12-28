// Nearby airports: which runways are in use right now, and the weather behind it.
// The METAR has no runway in it (that's the ATIS, which has no free API), so runways are read
// off the traffic itself: a plane low near the field, lined up with a runway and descending is
// landing on it; past a threshold, lined up and climbing, it's departing from it.
import { R_EARTH as R } from '../core/geo.js';

const WINDOW_MS = 15 * 60000; // runway use counts over the last 15 minutes
const RAD = Math.PI / 180;
const diff = (a, b) => ((a - b + 540) % 360) - 180;

// Position relative to a runway threshold: metres along its heading (+ = past the threshold,
// over or beyond the runway) and across it.
function relative(rwy, lat, lon) {
  const x = (lon - rwy.lon) * RAD * R * Math.cos(rwy.lat * RAD), y = (lat - rwy.lat) * RAD * R;
  const h = rwy.hdg * RAD;
  return { along: x * Math.sin(h) + y * Math.cos(h), across: x * Math.cos(h) - y * Math.sin(h) };
}

// { kind: 'landing' | 'departing', runway } at this airport, or null.
export function classify(a, airport) {
  const track = a.track ?? a.true_heading, rate = a.baro_rate ?? a.geom_rate;
  if (typeof a.alt_baro !== 'number' || a.alt_baro > airport.elevFt + 4000 || !Number.isFinite(track) || !Number.isFinite(rate)) return null;
  for (const rwy of airport.runways) {
    if (Math.abs(diff(track, rwy.hdg)) > 12) continue;
    const { along, across } = relative(rwy, a.lat, a.lon);
    if (Math.abs(across) > 1500) continue;
    if (rate < -200 && along > -20000 && along < 1000) return { kind: 'landing', runway: rwy.id };
    if (rate > 300 && along > 0 && along < 15000) return { kind: 'departing', runway: rwy.id };
  }
  return null;
}

// Head- (+) or tailwind (-) and crosswind in kt for a runway; null for variable or calm wind.
export function components(wdir, wspd, hdg) {
  if (!Number.isFinite(wdir) || !wspd) return null;
  const d = diff(wdir, hdg) * RAD;
  return { head: Math.round(wspd * Math.cos(d)), cross: Math.round(Math.abs(wspd * Math.sin(d))) };
}

// Runway use and METARs for the airports in config.json (server/config.js has the shape). An
// empty list is fine: nothing is observed or fetched. resolve: async () => the airports to watch
// instead, found from airport data (server/ourairports.js); update() calls it and switches over.
export function createAirports(initial, { resolve, log = console.warn } = {}) {
  let airports = initial;
  const seen = new Map(); // "LSZH landing 14" -> { icao, kind, id, hexes: Map(hex -> last time) }
  function observe(list, now = Date.now()) {
    if (!airports.length) return;
    for (const a of list) for (const ap of airports) {
      const c = classify(a, ap);
      if (!c) continue;
      const key = `${ap.icao} ${c.kind} ${c.runway}`;
      if (!seen.has(key)) seen.set(key, { icao: ap.icao, kind: c.kind, id: c.runway, hexes: new Map() });
      seen.get(key).hexes.set(a.hex, now);
      break;
    }
  }

  function inUse(icao, kind, now) {
    const out = [];
    for (const s of seen.values()) {
      if (s.icao !== icao || s.kind !== kind) continue;
      for (const [hex, t] of s.hexes) if (now - t > WINDOW_MS) s.hexes.delete(hex);
      if (s.hexes.size) out.push({ id: s.id, n: s.hexes.size });
    }
    return out.sort((a, b) => b.n - a.n);
  }

  const metars = {};
  async function pullMetars() {
    if (!airports.length) return;
    const ids = airports.map((a) => a.icao).join(',');
    const res = await fetch(`https://aviationweather.gov/api/data/metar?ids=${ids}&format=json`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`metar: ${res.status}`);
    // Airports without a METAR are left out of the answer, and none at all is an empty 204.
    const text = await res.text();
    // wdir can be the string 'VRB' (variable); components() treats that as no wind direction.
    for (const m of text.trim() ? JSON.parse(text) : []) metars[m.icaoId] = {
      raw: m.rawOb, at: m.obsTime * 1000, wdir: m.wdir, wspd: m.wspd, wgst: m.wgst ?? null,
      visib: m.visib, clouds: m.clouds ?? [], temp: m.temp, dewp: m.dewp, qnh: m.altim, cat: m.fltCat, wx: m.wxString ?? null,
    };
  }

  let lastError = null;
  async function update() {
    if (!resolve) return;
    let list;
    try {
      list = await resolve();
    } catch (e) {
      if (e.message !== lastError) log(`airports: ${e.message}`); // once, not every retry
      lastError = e.message;
      return;
    }
    lastError = null;
    if (list === airports) return;
    airports = list;
    const icaos = new Set(list.map((a) => a.icao));
    for (const [key, s] of seen) if (!icaos.has(s.icao)) seen.delete(key);
    console.log(`airports: ${list.map((a) => `${a.icao} (${a.name})`).join(', ') || 'none nearby'}`);
    await pullMetars().catch((e) => log(e.message));
  }

  function summary(now = Date.now()) {
    return airports.map((ap) => {
      const landing = inUse(ap.icao, 'landing', now), metar = metars[ap.icao] ?? null;
      return {
        icao: ap.icao, name: ap.name, landing, departing: inUse(ap.icao, 'departing', now),
        concept: ap.concepts[landing[0]?.id] ?? null, metar,
        wind: metar && ap.landingOptions.map((id) => ({ id, ...components(metar.wdir, metar.wspd, ap.runways.find((r) => r.id === id).hdg) })),
        // Thresholds for drawing the paths in use: auto airports are not in /api/config at page load.
        runways: ap.runways.map(({ id, lat, lon, hdg }) => ({ id, lat, lon, hdg })),
      };
    });
  }

  return { observe, pullMetars, update, summary, list: () => airports };
}
