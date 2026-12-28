// The way a plane took, kept for good: only the points that matter, packed small. Shared by the server,
// which records and compacts them (server/tracks.js), and the page, which draws them.
// A point is { t (epoch ms), lat, lon, alt (ft, null unknown), gap (true: nothing is known between it and
// the one before) }.
import { FT, R_EARTH } from './geo.js';
import { typeNames } from './names.js';
import { DAY_MS, hhmm, midnight, shortDate } from './time.js';
import { number } from './words.js';

const RAD = Math.PI / 180, M_DEG = R_EARTH * RAD;
export const GAP_MS = 90000;       // reports further apart are not joined by a line
export const FLIGHT_MS = 15 * 60000; // silent for this long: the next report starts another track
const MIDDLE_MAX = 240;            // reports one straight line may stand for
const FASTEST = 700;               // m/s: a jump beyond that is a bad position

// How far (across and along the way in m, in height in ft) the line may be from what was reported. Along is
// looser, since sources round the time of a position. FINE is what is recorded, COARSE what compacting leaves.
export const FINE = { across: 30, along: 150, alt: 75 };
export const COARSE = { across: 250, along: 600, alt: 400 };

// Whether p, reported between a and b, is where a straight and even flight from a to b would have been.
function onTheWay(a, b, p, tolerance) {
  const k = b.t > a.t ? (p.t - a.t) / (b.t - a.t) : 0, cos = Math.cos(a.lat * RAD);
  const bx = (b.lon - a.lon) * M_DEG * cos, by = (b.lat - a.lat) * M_DEG, len = Math.hypot(bx, by);
  const dx = (p.lon - a.lon) * M_DEG * cos - bx * k, dy = (p.lat - a.lat) * M_DEG - by * k;
  const along = len > 1 ? Math.abs(dx * bx + dy * by) / len : 0, across = len > 1 ? Math.abs(dx * by - dy * bx) / len : Math.hypot(dx, dy);
  if (across > tolerance.across || along > tolerance.along) return false;
  if ((a.alt == null) !== (p.alt == null) || (b.alt == null) !== (p.alt == null)) return false;
  return p.alt == null || Math.abs(a.alt + (b.alt - a.alt) * k - p.alt) <= tolerance.alt;
}

// A track being made. points: what is kept; its last one is the latest report and moves on as long as a
// line from the one before it passes close to everything reported since.
export const createTrack = (points = []) => ({ points, middle: [], odd: null });

// Adds a report. Returns false when it was left out: older than the last one, or a jump no plane makes.
export function addPoint(track, p, tolerance = FINE) {
  const { points } = track, last = points.at(-1);
  if (last && p.t <= last.t) return false;
  if (last && jumps(last, p)) {
    // Once may be a bad decode. Twice at the same place: the one before was wrong, or it was gone a while.
    const again = track.odd && !jumps(track.odd, p);
    track.odd = p;
    if (!again) return false;
    p = { ...p, gap: true };
  }
  track.odd = null;
  const gap = !!last && (p.gap || p.t - last.t > GAP_MS);
  const point = { t: p.t, lat: p.lat, lon: p.lon, alt: p.alt ?? null, gap };
  const from = points.at(-2);
  if (gap || !from || last.gap || track.middle.length >= MIDDLE_MAX || ![...track.middle, last].every((m) => onTheWay(from, point, m, tolerance))) {
    points.push(point);
    track.middle = [];
  } else {
    track.middle.push(last);
    points[points.length - 1] = point;
  }
  return true;
}
const jumps = (a, b) => Math.hypot((b.lat - a.lat) * M_DEG, (b.lon - a.lon) * M_DEG * Math.cos(a.lat * RAD)) > 500 + (FASTEST * (b.t - a.t)) / 1000;

// The same way with fewer points.
export function compact(points, tolerance = COARSE) {
  const track = createTrack();
  for (const p of points) {
    if (p.gap && track.points.length) { track.points.push(p); track.middle = []; } else addPoint(track, p, tolerance);
  }
  return track.points;
}

// --- packed: differences between points as variable-length numbers, about 8 bytes a point ---
const STEP_MS = 100, STEP_DEG = 1e-5, STEP_FT = 25, NO_ALT = -4000; // 1e-5 deg is a metre
const zig = (v) => (v < 0 ? -v * 2 - 1 : v * 2), zag = (v) => (v % 2 ? -(v + 1) / 2 : v / 2);

export function pack(points) {
  const out = [];
  const put = (v) => { while (v > 127) { out.push((v % 128) + 128); v = Math.floor(v / 128); } out.push(v); };
  let t = 0, lat = 0, lon = 0, alt = 0;
  for (const p of points) {
    const now = [Math.round(p.t / STEP_MS), Math.round(p.lat / STEP_DEG), Math.round(p.lon / STEP_DEG), p.alt == null ? NO_ALT : Math.round(p.alt / STEP_FT)];
    put((now[0] - t) * 2 + (p.gap ? 1 : 0)); put(zig(now[1] - lat)); put(zig(now[2] - lon)); put(zig(now[3] - alt));
    [t, lat, lon, alt] = now;
  }
  return Uint8Array.from(out);
}
export function unpack(bytes) {
  const out = [];
  let i = 0, t = 0, lat = 0, lon = 0, alt = 0;
  const get = () => { let v = 0, k = 1, b; do { b = bytes[i++]; v += (b & 127) * k; k *= 128; } while (b > 127); return v; };
  while (i < bytes.length) {
    const head = get(), gap = head % 2 === 1;
    t += Math.floor(head / 2); lat += zag(get()); lon += zag(get()); alt += zag(get());
    out.push({ t: t * STEP_MS, lat: lat * STEP_DEG, lon: lon * STEP_DEG, alt: alt === NO_ALT ? null : alt * STEP_FT, gap });
  }
  return out;
}
export const unpackText = (base64) => unpack(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));

// --- on the page ---
export const SPANS = [{ key: '1h', name: '1 hour', ms: 3600000 }, { key: '24h', name: '24 hours', ms: 24 * 3600000 }, { key: '7d', name: '7 days', ms: 7 * 24 * 3600000 }];
export const TRACKS_MAX = 10000; // in one answer, the latest ones
// Heights that get a colour of their own, m above sea; the last one is open.
export const BANDS = [{ to: 1500, name: 'below 1500 m' }, { to: 4000, name: 'to 4000 m' }, { to: 8000, name: 'to 8000 m' }, { to: Infinity, name: 'higher' }];
export const bandOf = (altFt) => (altFt == null ? BANDS.length - 1 : BANDS.findIndex((b) => altFt * FT < b.to));

// One track in two lines: who, and when it was where it is pointed at (a point of it, null when it is not).
export function trackLines(track, at, now) {
  const day = midnight(at?.t ?? track.from) === midnight(now) ? '' : `${shortDate(at?.t ?? track.from, now)}, `;
  const type = typeNames(track.type)?.short;
  return [[track.callsign ?? track.registration ?? track.hex.toUpperCase(), type].filter(Boolean).join(', '),
    at ? `${day}${hhmm(at.t)}${at.alt == null ? '' : ` at ${number.format(Math.round((at.alt * FT) / 10) * 10)} m`}` : `${day}${hhmm(track.from)} to ${hhmm(track.to)}`];
}

// How old tracks have to be to be compacted or deleted.
export const OLDER = [{ key: 7, name: 'a week' }, { key: 30, name: '30 days' }, { key: 90, name: '90 days' }, { key: 365, name: 'a year' }];
// The ages the Storage page counts them by, days: from (0: now) to.
export const AGES = [{ key: 'week', name: 'Last 7 days', from: 0, to: 7 }, { key: 'month', name: '7 to 30 days', from: 7, to: 30 }, { key: 'quarter', name: '30 to 90 days', from: 30, to: 90 },
  { key: 'year', name: '90 days to a year', from: 90, to: 365 }, { key: 'older', name: 'Older than a year', from: 365, to: 1e5 }];
// What a year adds in bytes, from the days recorded lately (server/tracks.js usage); null when that is less than one.
export function paceOf({ now, oldest, ages }) {
  const days = Math.min(AGES[0].to, (now - oldest) / DAY_MS);
  return days >= 1 ? (ages[0].bytes / days) * 365 : null;
}
export const bytesWords = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} kB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);
