import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { apply, encodeStars, gmst, limitingMagnitude, moonEcliptic, moonPosition, parseStars, radec, refract, starMatrix } from './astro.js';
import { dirOf } from './projection.js';

const RAD = Math.PI / 180;
// Angle between two directions given as (az, el), degrees.
const apart = (a, b) => {
  const u = dirOf(...a), v = dirOf(...b);
  return Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])) / RAD;
};
const azel = (v) => [((Math.atan2(v[0], v[1]) / RAD) + 360) % 360, Math.asin(v[2]) / RAD];

// Reference values: PyEphem 4.2 (pressure 0: geometric, topocentric), places public, times UTC.
const CASES = [
  { lat: 47.3779, lon: 8.5403, t: '2026-12-11T21:00:00Z', moon: [267.5315, -32.7468], phase: 0.0719, polaris: [0.0503, 47.9966], sirius: [125.4218, 7.8544], lst: 44.1287 },
  { lat: 40.7128, lon: -74.006, t: '2025-03-14T06:00:00Z', moon: [202.0726, 49.5787], phase: 1.0, polaris: [359.4999, 40.2165], sirius: [254.9957, -8.2919], lst: 188.1069 },
  { lat: -33.8688, lon: 151.2093, t: '2026-06-21T12:30:00Z', moon: [279.3747, 12.8605], phase: 0.4625, polaris: [0.2882, -34.4503], sirius: [217.3434, -30.3371], lst: 248.4312 },
];
const POLARIS = radec(37.9546, 89.2641), SIRIUS = radec(101.2872, -16.7161); // J2000

test('local sidereal time', () => {
  for (const c of CASES) expect(Math.abs(((gmst(Date.parse(c.t)) + c.lon - c.lst + 540) % 360) - 180)).toBeLessThan(0.01);
});

test('Polaris stands at about the latitude, due north; Sirius where it should be', () => {
  for (const c of CASES) {
    const m = starMatrix(Date.parse(c.t), c.lat, c.lon);
    const p = azel(apply(m, POLARIS)), s = azel(apply(m, SIRIUS));
    expect(apart(p, c.polaris)).toBeLessThan(0.03);
    expect(Math.abs(p[1] - c.lat)).toBeLessThan(1);
    expect(apart(s, c.sirius)).toBeLessThan(0.03);
  }
});

test('the moon against Meeus example 47.a (1992 April 12, 0h TD)', () => {
  const m = moonEcliptic(Date.parse('1992-04-12T00:00:00Z') - 69 * 1000); // 0h TD: the code adds its ΔT of 69 s to UT
  expect(Math.abs(m.lon - 133.162655)).toBeLessThan(0.02);
  expect(Math.abs(m.lat - -3.229126)).toBeLessThan(0.02);
  expect(Math.abs(m.dist - 368409.7)).toBeLessThan(150);
});

test('the moon seen from home, and its phase, against PyEphem', () => {
  for (const c of CASES) {
    const m = moonPosition(Date.parse(c.t), c.lat, c.lon);
    expect(apart([m.azimuth, m.altitude], c.moon)).toBeLessThan(0.05);
    expect(Math.abs(m.lit - c.phase)).toBeLessThan(0.01);
    expect(m.radius).toBeGreaterThan(0.24); expect(m.radius).toBeLessThan(0.28);
  }
});

test('refraction lifts the horizon by about half a degree, nothing overhead', () => {
  expect(refract(0) - 0).toBeGreaterThan(0.45); expect(refract(0) - 0).toBeLessThan(0.6);
  expect(refract(45) - 45).toBeLessThan(0.02);
  expect(refract(-5)).toBe(-5);
});

test('stars fade in through twilight', () => {
  expect(limitingMagnitude(10)).toBeLessThan(-1);
  expect(limitingMagnitude(-6)).toBeCloseTo(1.8, 5);
  expect(limitingMagnitude(-30)).toBe(5.6);
  let last = -Infinity;
  for (let a = 0; a >= -20; a -= 0.5) { const m = limitingMagnitude(a); expect(m).toBeGreaterThanOrEqual(last); last = m; }
});

test('the catalogue round-trips and holds the bright stars', () => {
  const back = parseStars(encodeStars([{ ra: 101.2872, dec: -16.7161, mag: -1.46, bv: 0 }]));
  expect(back.n).toBe(1); expect(back.mag[0]).toBeCloseTo(-1.45, 1);
  const cat = parseStars(new Uint8Array(readFileSync(new URL('./assets/stars.bin', import.meta.url))));
  expect(cat.n).toBeGreaterThan(2000); expect(cat.n).toBeLessThan(5000);
  const brightest = [...cat.mag].sort((a, b) => a - b)[0];
  expect(brightest).toBeLessThan(-1.3); // Sirius
  let found = false;
  for (let i = 0; i < cat.n; i++) {
    const d = cat.xyz[i * 3] * POLARIS[0] + cat.xyz[i * 3 + 1] * POLARIS[1] + cat.xyz[i * 3 + 2] * POLARIS[2];
    if (d > Math.cos(0.05 * RAD)) found = true; // float32: a finer test cannot resolve
  }
  expect(found).toBe(true);
});
