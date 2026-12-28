// The night sky for one place and time: sidereal time, star and moon positions seen from home,
// the moon's phase, and atmospheric refraction. Low-precision formulas (Meeus, "Astronomical
// Algorithms", ch. 12, 21, 47, 48): a few hundredths of a degree for the moon, far below a pixel
// at any zoom the view allows. Directions come out as unit vectors (east, north, up).
import { DAY_MS } from './time.js';

const RAD = Math.PI / 180;
const DELTA_T_S = 69; // TT - UT, seconds (2020s); moves the moon by about 0.01°

export const julian = (ms) => ms / DAY_MS + 2440587.5;
const centuries = (jd) => (jd - 2451545) / 36525;
const norm360 = (d) => ((d % 360) + 360) % 360;

// Greenwich mean sidereal time, degrees.
export function gmst(ms) {
  const jd = julian(ms), T = centuries(jd);
  return norm360(280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - (T * T * T) / 38710000);
}

// Rows of the rotation from equatorial coordinates of date (x to the equinox, z to the pole) to
// east, north, up at latitude lat (deg) and local sidereal time lst (deg).
export function equatorialToEnu(lat, lst) {
  const p = lat * RAD, t = lst * RAD, sp = Math.sin(p), cp = Math.cos(p), st = Math.sin(t), ct = Math.cos(t);
  return [[-st, ct, 0], [-sp * ct, -sp * st, cp], [cp * ct, cp * st, sp]];
}

// Precession from J2000 to the date (IAU 1976 angles) as a rotation matrix.
export function precession(ms) {
  const T = centuries(julian(ms)), as = RAD / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * as;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * as;
  const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * as;
  const cz = Math.cos(zeta), sz = Math.sin(zeta), cZ = Math.cos(z), sZ = Math.sin(z), ct = Math.cos(th), st = Math.sin(th);
  return [
    [cZ * ct * cz - sZ * sz, -cZ * ct * sz - sZ * cz, -cZ * st],
    [sZ * ct * cz + cZ * sz, -sZ * ct * sz + cZ * cz, -sZ * st],
    [st * cz, -st * sz, ct],
  ];
}

const mul = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
export const apply = (m, v, out = [0, 0, 0]) => {
  const [x, y, z] = v;
  out[0] = m[0][0] * x + m[0][1] * y + m[0][2] * z;
  out[1] = m[1][0] * x + m[1][1] * y + m[1][2] * z;
  out[2] = m[2][0] * x + m[2][1] * y + m[2][2] * z;
  return out;
};
export const radec = (ra, dec) => [Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)];

// J2000 star directions -> east, north, up at home and time: one matrix for the whole catalogue.
export function starMatrix(ms, lat, lon) {
  return mul(equatorialToEnu(lat, gmst(ms) + lon), precession(ms));
}

// Refraction lifts what is near the horizon: true altitude (deg) -> apparent altitude
// (Saemundsson, standard pressure and temperature). About 0.5° at the horizon.
export function refract(alt) {
  if (alt < -2) return alt;
  const h = Math.max(alt, -1.9);
  return alt + 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * RAD) / 60;
}

// --- the moon ---------------------------------------------------------------------------------
// Meeus table 47.A and 47.B, the larger terms: [D, M, M', F, longitude 1e-6°, distance m].
const LR = [
  [0, 0, 1, 0, 6288774, -20905355], [2, 0, -1, 0, 1274027, -3699111], [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925], [0, 1, 0, 0, -185116, 48888], [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158], [2, -1, -1, 0, 57066, -152138], [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586], [0, 1, -1, 0, -40923, -129620], [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755], [2, 0, 0, -2, 15327, 10321], [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661], [4, 0, -1, 0, 10675, -34782], [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636], [2, 1, -1, 0, -7888, 24208], [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379], [1, 1, 0, 0, 4987, -16675], [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445], [4, 0, 0, 0, 3861, -11650], [2, 0, -3, 0, 3665, 14403],
  [0, 1, -2, 0, -2689, -7003], [2, 0, -1, 2, -2602, 0], [2, -1, -2, 0, 2390, 10056],
  [1, 0, 1, 0, -2348, 6322], [2, -2, 0, 0, 2236, -9884], [0, 1, 2, 0, -2120, 5751], [0, 2, 0, 0, -2069, 0],
];
const B = [
  [0, 0, 0, 1, 5128122], [0, 0, 1, 1, 280602], [0, 0, 1, -1, 277693], [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413], [2, 0, -1, -1, 46271], [2, 0, 0, 1, 32573], [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266], [0, 0, 2, -1, 8822], [2, -1, 0, -1, 8216], [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200], [2, 1, 0, -1, -3359], [2, -1, -1, 1, 2463], [2, -1, 0, 1, 2211],
  [2, -1, -1, -1, 2065], [0, 1, -1, -1, -1870], [4, 0, -1, -1, 1828], [0, 1, 0, 1, -1794],
];

// Geocentric ecliptic longitude, latitude (deg, of date) and distance (km) of the moon.
export function moonEcliptic(ms) {
  const T = centuries(julian(ms + DELTA_T_S * 1000));
  const Lp = 218.3164477 + 481267.88123421 * T, D = 297.8501921 + 445267.1114034 * T;
  const M = 357.5291092 + 35999.0502909 * T, Mp = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const arg = (d, m, mp, f) => (d * D + m * M + mp * Mp + f * F) * RAD;
  const e = (m) => (m === 0 ? 1 : Math.abs(m) === 1 ? E : E * E);
  let l = 0, r = 0, b = 0;
  for (const [d, m, mp, f, cl, cr] of LR) { const a = arg(d, m, mp, f); l += cl * e(m) * Math.sin(a); r += cr * e(m) * Math.cos(a); }
  for (const [d, m, mp, f, cb] of B) b += cb * e(m) * Math.sin(arg(d, m, mp, f));
  const A1 = (119.75 + 131.849 * T) * RAD, A2 = (53.09 + 479264.29 * T) * RAD, A3 = (313.45 + 481266.484 * T) * RAD;
  l += 3958 * Math.sin(A1) + 1962 * Math.sin((Lp - F) * RAD) + 318 * Math.sin(A2);
  b += -2235 * Math.sin(Lp * RAD) + 382 * Math.sin(A3) + 175 * Math.sin(A1 - F * RAD) + 175 * Math.sin(A1 + F * RAD)
    + 127 * Math.sin((Lp - Mp) * RAD) - 115 * Math.sin((Lp + Mp) * RAD);
  return { lon: norm360(Lp + l / 1e6), lat: b / 1e6, dist: 385000.56 + r / 1000 };
}

const obliquity = (ms) => 23.4392911 - 0.0130042 * centuries(julian(ms));
// Ecliptic (deg) -> equatorial unit vector of date.
function eclipticVector(lon, lat, ms) {
  const e = obliquity(ms) * RAD, l = lon * RAD, b = lat * RAD;
  const x = Math.cos(b) * Math.cos(l), y = Math.cos(b) * Math.sin(l), z = Math.sin(b);
  return [x, y * Math.cos(e) - z * Math.sin(e), y * Math.sin(e) + z * Math.cos(e)];
}

// The sun's ecliptic longitude (deg), as in sun.js.
export function sunLongitude(ms) {
  const d = julian(ms) - 2451545, M = (357.5291 + 0.98560028 * d) * RAD;
  return norm360((M + (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) * RAD) / RAD + 102.9372 + 180);
}

const EARTH_KM = 6378.137;
// The moon seen from home: unit vector (east, north, up) without refraction, its true altitude
// and azimuth, distance, angular radius, the lit fraction and the phase angle (0 full, 180 new).
// Topocentric: from the observer, not the earth's centre (that alone moves it by up to 1°).
export function moonPosition(ms, lat, lon) {
  const m = moonEcliptic(ms), g = eclipticVector(m.lon, m.lat, ms).map((v) => v * m.dist);
  const lst = (gmst(ms) + lon) * RAD, p = lat * RAD;
  const obs = [EARTH_KM * Math.cos(p) * Math.cos(lst), EARTH_KM * Math.cos(p) * Math.sin(lst), EARTH_KM * Math.sin(p)];
  const t = g.map((v, i) => v - obs[i]), dist = Math.hypot(...t);
  const enu = apply(equatorialToEnu(lat, lst / RAD), t.map((v) => v / dist));
  const sun = eclipticVector(sunLongitude(ms), 0, ms);
  const cosElong = (g[0] * sun[0] + g[1] * sun[1] + g[2] * sun[2]) / m.dist;
  const elong = Math.acos(Math.max(-1, Math.min(1, cosElong)));
  const phase = Math.atan2(149597870 * Math.sin(elong), m.dist - 149597870 * Math.cos(elong)) / RAD;
  return {
    enu, dist,
    altitude: Math.asin(enu[2]) / RAD, azimuth: norm360(Math.atan2(enu[0], enu[1]) / RAD),
    radius: Math.asin(1737.4 / dist) / RAD, // about 0.26°
    phase, lit: (1 + Math.cos(phase * RAD)) / 2,
  };
}

// --- stars ------------------------------------------------------------------------------------
// core/assets/stars.bin, written by scripts/build-stars.js from the Yale Bright Star Catalogue:
// 'STR1', uint32 count, then per star uint16 RA (of 24 h), int16 Dec (of 90°), uint8 (V + 2) * 20,
// int8 (B - V) * 50. Returns J2000 unit vectors, magnitudes and colour indices.
export function parseStars(buffer) {
  const v = new DataView(buffer.buffer ?? buffer, buffer.byteOffset ?? 0, buffer.byteLength);
  if (v.getUint32(0) !== 0x53545231) throw new Error('not a star catalogue');
  const n = v.getUint32(4, true), xyz = new Float32Array(n * 3), mag = new Float32Array(n), bv = new Float32Array(n);
  for (let i = 0, o = 8; i < n; i++, o += 6) {
    const ra = (v.getUint16(o, true) / 65536) * 360, dec = (v.getInt16(o + 2, true) / 32767) * 90;
    const u = radec(ra, dec);
    xyz[i * 3] = u[0]; xyz[i * 3 + 1] = u[1]; xyz[i * 3 + 2] = u[2];
    mag[i] = v.getUint8(o + 4) / 20 - 2;
    bv[i] = v.getInt8(o + 5) / 50;
  }
  return { n, xyz, mag, bv };
}

export function encodeStars(stars) {
  const out = new DataView(new ArrayBuffer(8 + stars.length * 6));
  out.setUint32(0, 0x53545231);
  out.setUint32(4, stars.length, true);
  stars.forEach(({ ra, dec, mag, bv }, i) => {
    const o = 8 + i * 6;
    out.setUint16(o, Math.round((ra / 360) * 65536) % 65536, true);
    out.setInt16(o + 2, Math.round((dec / 90) * 32767), true);
    out.setUint8(o + 4, Math.max(0, Math.min(255, Math.round((mag + 2) * 20))));
    out.setInt8(o + 5, Math.max(-127, Math.min(127, Math.round((bv ?? 0.6) * 50))));
  });
  return new Uint8Array(out.buffer);
}

// The faintest stars you can see with the sun at sunAlt (deg): none in daylight, a few bright
// ones in civil dusk, all of the catalogue in a dark night. A city sky would stop near 4.5.
export function limitingMagnitude(sunAlt) {
  if (sunAlt > -2) return -2;
  const pts = [[-2, -1], [-4, 0.5], [-6, 1.8], [-9, 3.4], [-12, 4.6], [-15, 5.3], [-18, 5.6]];
  for (let i = 1; i < pts.length; i++) {
    const [a0, m0] = pts[i - 1], [a1, m1] = pts[i];
    if (sunAlt >= a1) return m0 + ((sunAlt - a0) / (a1 - a0)) * (m1 - m0);
  }
  return 5.6;
}
