// The horizon seen from home: for each azimuth, how high the hills rise, as the elevation angle
// from your eye, with the earth's curvature and standard refraction. Kept by distance band, so
// the view can draw near hills dark and far ones pale, and so a plane is hidden only by hills
// nearer than it is. Computed once per place from elevation tiles (horizon-worker.js) and cached.
import { R_EARTH } from './geo.js';

const RAD = Math.PI / 180;
export const K_REFRACTION = 0.13; // standard terrestrial refraction: light bends with 0.13 of the earth's curvature
export const AZ_STEP = 0.25;      // deg between rays
export const MAX_M = 200000;      // far enough for mountains to show over the curve of the earth
export const START_M = 250;       // closer than this, your own roof and the neighbours: `blocked` describes those
// Distance bands (m): near hills, then layers further out, each paler.
export const BANDS = [[START_M, 3000], [3000, 12000], [12000, 40000], [40000, 100000], [100000, MAX_M]];
export const NONE = -90;

// Apparent elevation angle (deg) of a point dh metres above the eye at ground distance d (m):
// the earth curves away by d²/2R, refraction gives back K of that.
export const sightAngle = (dh, d) => Math.atan2(dh - (d * d * (1 - K_REFRACTION)) / (2 * R_EARTH), d) / RAD;

// The same lift for anything seen at distance d: refraction raises it by K·d/2R (rad).
export const refractionLift = (d) => (K_REFRACTION * d) / (2 * R_EARTH) / RAD;

// Sample distances along a ray: every 25 m near home, growing to 0.6% of the distance.
export function rayDistances(from = START_M, to = MAX_M) {
  const out = [];
  for (let d = from; d <= to; d += Math.max(25, d * 0.006)) out.push(d);
  return Float64Array.from(out);
}

// heightAt(lat, lon, d): ground height (m, same datum as eye) at a point d metres away, NaN where
// unknown. eye: height of your eye (m, same datum). Returns { azStep, bands: [{ from, to, angle, at }] }
// with angle a Float32Array per azimuth (NONE where the band has no data) and at the distance of
// that highest point in tens of metres (a Uint16Array), so a plane in the middle of a band is
// hidden only by a ridge in front of it.
export function computeHorizon({ heightAt, lat, lon, eye, azStep = AZ_STEP, bands = BANDS, distances = rayDistances() }) {
  const n = Math.round(360 / azStep), p1 = lat * RAD, sp1 = Math.sin(p1), cp1 = Math.cos(p1);
  const out = bands.map(([from, to]) => ({ from, to, angle: new Float32Array(n).fill(NONE), at: new Uint16Array(n) }));
  const sinD = distances.map((d) => Math.sin(d / R_EARTH)), cosD = distances.map((d) => Math.cos(d / R_EARTH));
  for (let i = 0; i < n; i++) {
    const th = i * azStep * RAD, st = Math.sin(th), ct = Math.cos(th);
    let b = 0;
    for (let k = 0; k < distances.length; k++) {
      const d = distances[k];
      while (b < bands.length - 1 && d >= bands[b][1]) b++;
      if (d < bands[b][0] || d > bands[b][1]) continue;
      const sp2 = sp1 * cosD[k] + cp1 * sinD[k] * ct, p2 = Math.asin(sp2);
      const l2 = lon + Math.atan2(st * sinD[k] * cp1, cosD[k] - sp1 * sp2) / RAD;
      const h = heightAt(p2 / RAD, l2, d);
      if (!Number.isFinite(h)) continue;
      const a = sightAngle(h - eye, d);
      if (a > out[b].angle[i]) { out[b].angle[i] = a; out[b].at[i] = Math.round(d / 10); }
    }
  }
  return { azStep, bands: out };
}

// Flat country (or no elevation data): the sea-level horizon dips below 0° by the eye's height.
export function flatHorizon(eyeAboveGround = 1.7, azStep = AZ_STEP) {
  const n = Math.round(360 / azStep), dip = -Math.acos(R_EARTH / (R_EARTH + eyeAboveGround)) / RAD;
  const far = Math.round(Math.sqrt(2 * R_EARTH * eyeAboveGround) / 10);
  return { azStep, flat: true, bands: BANDS.map(([from, to], i) => ({ from, to, angle: new Float32Array(n).fill(i === BANDS.length - 1 ? dip : NONE), at: new Uint16Array(n).fill(i === BANDS.length - 1 ? far : 0) })) };
}

const sample = (arr, azStep, az) => {
  const n = arr.length, f = ((((az % 360) + 360) % 360) / azStep), i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
  if (arr[i] === NONE || arr[j] === NONE) return Math.max(arr[i], arr[j]);
  return arr[i] + (arr[j] - arr[i]) * t;
};
// A band's angle at any azimuth, between rays linearly.
export const bandAt = (h, b, az) => sample(h.bands[b].angle, h.azStep, az);

// The skyline (deg) at an azimuth from all hills nearer than dist (m). In the band that holds dist,
// its highest ridge counts only if it lies in front.
export function skylineAt(h, az, dist = Infinity) {
  let best = NONE;
  const i = Math.round((((az % 360) + 360) % 360) / h.azStep) % h.bands[0].angle.length;
  for (const band of h.bands) {
    if (band.from >= dist) break;
    if (band.to > dist && band.at[i] * 10 >= dist) continue;
    best = Math.max(best, sample(band.angle, h.azStep, az));
  }
  return best;
}

// config `blocked`: [[fromDeg, toDeg, belowDeg], ...] clockwise, may wrap through north.
export const inSector = (az, from, to) => (from <= to ? az >= from && az <= to : az >= from || az <= to);
export function blockedAt(blocked, az) {
  const a = ((az % 360) + 360) % 360;
  let best = NONE;
  for (const [from, to, below] of blocked ?? []) if (inSector(a, from, to)) best = Math.max(best, below);
  return best;
}

// The skyline once round, one value (deg) per degree from north: hills and blocked sectors, the highest
// within each degree.
export const skylineRound = (h, blocked) => Array.from({ length: 360 }, (_, az) =>
  Math.round(Math.max(blockedAt(blocked, az), ...[0, 0.25, 0.5, 0.75].map((d) => skylineAt(h, az + d))) * 100) / 100);

// Is something at azimuth az, elevation el (deg), dist (m) away behind the hills or a blocked sector?
// 'hill', 'blocked' or null.
export function hiddenBy(h, blocked, az, el, dist) {
  if (el < blockedAt(blocked, az)) return 'blocked';
  if (h && el < skylineAt(h, az, dist)) return 'hill';
  return null;
}

// Compact form for the cache: per band, angles in hundredths of a degree as int16, then the
// distances, base64.
export function encodeHorizon(h) {
  const n = h.bands[0].angle.length, m = h.bands.length, buf = new Int16Array(n * m * 2), at = new Uint16Array(buf.buffer);
  h.bands.forEach((b, i) => {
    for (let k = 0; k < n; k++) { buf[i * n + k] = Math.round(Math.max(NONE, b.angle[k]) * 100); at[(m + i) * n + k] = b.at[k]; }
  });
  const bytes = new Uint8Array(buf.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { azStep: h.azStep, ranges: h.bands.map((b) => [b.from, b.to]), data: btoa(s), flat: !!h.flat };
}
export function decodeHorizon(e) {
  if (!e || typeof e !== 'object' || !(typeof e.azStep === 'number' && Number.isFinite(e.azStep) && e.azStep > 0)
    || !Array.isArray(e.ranges) || !e.ranges.length || typeof e.data !== 'string' || !e.data.length
    || !e.ranges.every((r) => Array.isArray(r) && r.length === 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]))) {
    throw new Error('corrupt horizon cache');
  }
  const bin = atob(e.data), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const m = e.ranges.length;
  if (!bytes.length || bytes.length % (m * 4) !== 0) throw new Error('corrupt horizon cache');
  const all = new Int16Array(bytes.buffer), at = new Uint16Array(bytes.buffer), n = all.length / m / 2;
  return {
    azStep: e.azStep, flat: !!e.flat,
    bands: e.ranges.map(([from, to], i) => ({
      from, to, angle: Float32Array.from(all.subarray(i * n, (i + 1) * n), (v) => v / 100), at: at.slice((m + i) * n, (m + i + 1) * n),
    })),
  };
}
