// The aircraft record every source produces and the browser receives.
import { R_EARTH as R } from '../core/geo.js';

const RAD = Math.PI / 180;

// The upstream fields the app reads (src/scene.js, airports.js); the rest of readsb's ~50 per
// aircraft is dropped before it reaches a browser. `t` is the ICAO type code, `r` the registration.
export const FIELDS = ['hex', 'flight', 'r', 't', 'desc', 'squawk', 'lat', 'lon', 'alt_baro', 'alt_geom',
  'gs', 'track', 'true_heading', 'baro_rate', 'geom_rate'];
const MAX_SEEN_S = 60; // older positions are no use for a live view

// A fake receiver (bench/receiver.js) says so in its answers. It is only taken for a source that says it as well,
// so made-up planes never end up in a real history by a wrong address.
export function honest(json, def) {
  if (json?.simulated && !def.simulated) throw new Error('this is a simulated receiver, see SIMULATE in the README');
  return json;
}

function listOf(json) {
  const list = json?.ac ?? json?.aircraft;
  if (!Array.isArray(list) || !Number.isFinite(json.now)) throw new Error('not a readsb-style aircraft list');
  return { list, at: json.now > 1e11 ? json.now : json.now * 1000 };
}

// readsb aircraft.json answers { now: epoch s, aircraft }, the public v2 APIs { now: epoch ms, ac }.
// Each aircraft gets pos_at = when its position was measured (epoch ms; `t` is taken, it's the
// type code) and src = the source id.
export function normalize(json, src) {
  const { list, at } = listOf(json), out = [];
  for (const a of list) {
    if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon) || typeof a.hex !== 'string' || (a.seen_pos ?? 0) >= MAX_SEEN_S) continue;
    const slim = { pos_at: at - (a.seen_pos ?? 0) * 1000, src };
    for (const k of FIELDS) if (a[k] != null) slim[k] = a[k];
    slim.hex = slim.hex.toLowerCase();
    out.push(slim);
  }
  return out;
}

// How a receiver hears each aircraft, also those that send no position and so are missing above:
// { hex, callsign, level (dBFS, always negative), messages (from this aircraft so far), heardAt and
// posAt (epoch ms of the last message and the last position, posAt null without one), via (readsb's
// `type`: 'adsb_icao' sent by the aircraft itself, 'mlat' worked out by others, ...) }. What the
// receiver does not say is null. For your own receiver only: a public API's numbers are of
// somebody else's antenna.
export function reception(json) {
  const { list, at } = listOf(json), num = (v) => (Number.isFinite(v) ? v : null), out = [];
  for (const a of list) {
    if (typeof a.hex !== 'string' || (a.seen ?? 0) >= MAX_SEEN_S) continue;
    const placed = Number.isFinite(a.lat) && Number.isFinite(a.lon) && (a.seen_pos ?? 0) < MAX_SEEN_S;
    out.push({
      hex: a.hex.toLowerCase(), callsign: (typeof a.flight === 'string' && a.flight.trim()) || null,
      level: num(a.rssi), messages: num(a.messages), heardAt: at - (a.seen ?? 0) * 1000,
      posAt: placed ? at - (a.seen_pos ?? 0) * 1000 : null, via: typeof a.type === 'string' ? a.type : null,
    });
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
