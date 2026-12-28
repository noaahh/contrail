// The aircraft record every source produces and the browser receives.
import { R_EARTH as R } from '../core/geo.js';

const RAD = Math.PI / 180;

// The upstream fields the app reads (src/scene.js, airports.js); the rest of readsb's ~50 per
// aircraft is dropped before it reaches a browser. `t` is the ICAO type code, `r` the registration.
export const FIELDS = ['hex', 'flight', 'r', 't', 'desc', 'squawk', 'lat', 'lon', 'alt_baro', 'alt_geom',
  'gs', 'track', 'true_heading', 'baro_rate', 'geom_rate'];
const MAX_SEEN_S = 60; // older positions are no use for a live view

// readsb aircraft.json answers { now: epoch s, aircraft }, the public v2 APIs { now: epoch ms, ac }.
// Each aircraft gets pos_at = when its position was measured (epoch ms; `t` is taken, it's the
// type code) and src = the source id.
export function normalize(json, src) {
  const list = json?.ac ?? json?.aircraft;
  if (!Array.isArray(list) || !Number.isFinite(json.now)) throw new Error('not a readsb-style aircraft list');
  const at = json.now > 1e11 ? json.now : json.now * 1000;
  const out = [];
  for (const a of list) {
    if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon) || typeof a.hex !== 'string' || (a.seen_pos ?? 0) >= MAX_SEEN_S) continue;
    const slim = { pos_at: at - (a.seen_pos ?? 0) * 1000, src };
    for (const k of FIELDS) if (a[k] != null) slim[k] = a[k];
    slim.hex = slim.hex.toLowerCase();
    out.push(slim);
  }
  return out;
}

// Distance (m) and bearing (deg) from home. Flat-earth, fine within the feed radius.
export function fromHome(home, lat, lon) {
  const x = (lon - home.lon) * RAD * R * Math.cos(home.lat * RAD), y = (lat - home.lat) * RAD * R;
  return { dist: Math.hypot(x, y), bearing: (Math.atan2(x, y) / RAD + 360) % 360 };
}

export const USER_AGENT = 'plane-gazing/1.0';

// Failed requests throw an HttpError; 429 carries Retry-After in ms when the server sent one.
export class HttpError extends Error {
  constructor(url, res) {
    super(`${url}: ${res.status}`);
    this.status = res.status;
    const s = Number(res.headers.get('retry-after'));
    this.retryAfterMs = Number.isFinite(s) && s >= 0 ? s * 1000 : null;
  }
}

export async function getJson(url, headers = {}) {
  // adsb.lol rejects the generic default user agent of Node and Bun, so name the app.
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, ...headers }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new HttpError(url, res);
  return res.json();
}
