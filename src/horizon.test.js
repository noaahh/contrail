import { expect, test } from 'bun:test';
import { bandAt, blockedAt, computeHorizon, decodeHorizon, encodeHorizon, flatHorizon, hiddenBy, NONE, sightAngle, skylineAt } from './horizon.js';

// Two public summits seen from the Uetliberg (Uto Kulm, 869 m, eye 1.7 m up), on synthetic ground:
// 400 m everywhere, each summit a 300 m wide plateau at its height falling off around it.
// Expected bearings and angles: pyproj on the WGS84 ellipsoid (geodesic bearing, exact ECEF
// geometry), plus standard refraction (k = 0.13): Säntis 99.489°, 1.1745°, 65.4 km;
// Rigi Kulm 180.858°, 1.5017°, 32.6 km.
const EYE = { lat: 47.34946, lon: 8.4917, h: 869 + 1.7 };
const PEAKS = [{ lat: 47.24937, lon: 9.34331, h: 2502 }, { lat: 47.05645, lon: 8.48528, h: 1797.5 }];
const RAD = Math.PI / 180;
const heightAt = (lat, lon) => {
  let h = 400;
  for (const p of PEAKS) {
    const dx = (lon - p.lon) * RAD * 6371000 * Math.cos(p.lat * RAD), dy = (lat - p.lat) * RAD * 6371000;
    const r = Math.max(0, Math.hypot(dx, dy) - 300);
    h = Math.max(h, 400 + (p.h - 400) * Math.exp(-(r * r) / (2 * 1500 ** 2)));
  }
  return h;
};
const horizon = computeHorizon({ heightAt, lat: EYE.lat, lon: EYE.lon, eye: EYE.h });

const peakNear = (az0) => {
  let best = { az: 0, el: NONE };
  for (let az = az0 - 3; az <= az0 + 3; az += 0.05) { const el = skylineAt(horizon, az); if (el > best.el) best = { az, el }; }
  return best;
};

test('Säntis stands where pyproj puts it, at the right height over the curve of the earth', () => {
  const s = peakNear(99.5);
  expect(Math.abs(s.az - 99.489)).toBeLessThan(0.15);
  expect(Math.abs(s.el - 1.1745)).toBeLessThan(0.03);
  expect(bandAt(horizon, 3, 99.489)).toBeCloseTo(s.el, 1); // the 40 to 100 km band
  expect(bandAt(horizon, 1, 99.489)).toBeLessThan(0);
});

test('Rigi Kulm, due south, in the 12 to 40 km band', () => {
  const r = peakNear(180.9);
  expect(Math.abs(r.az - 180.858)).toBeLessThan(0.15);
  expect(Math.abs(r.el - 1.5017)).toBeLessThan(0.03);
  expect(bandAt(horizon, 2, 180.858)).toBeCloseTo(r.el, 1);
});

test('only hills nearer than a plane hide it', () => {
  expect(hiddenBy(horizon, [], 99.5, 1.0, 80000)).toBe('hill');
  expect(hiddenBy(horizon, [], 99.5, 1.0, 30000)).toBe(null);
  expect(hiddenBy(horizon, [], 99.5, 1.3, 80000)).toBe(null);
  // In the band that holds the plane, only a ridge in front of it: Säntis is 65 km out.
  expect(hiddenBy(horizon, [], 99.5, 1.0, 66000)).toBe('hill');
  expect(hiddenBy(horizon, [], 99.5, 1.0, 60000)).toBe(null);
});

test('flat ground drops away below the horizontal', () => {
  expect(sightAngle(-470, 10000)).toBeLessThan(-2);
  const flat = flatHorizon(1.7);
  expect(skylineAt(flat, 42)).toBeCloseTo(-0.042, 2);
  expect(flat.flat).toBe(true);
});

test('blocked sectors, also through north', () => {
  const blocked = [[280, 340, 8], [350, 20, 15]];
  expect(blockedAt(blocked, 300)).toBe(8);
  expect(blockedAt(blocked, 5)).toBe(15);
  expect(blockedAt(blocked, 100)).toBe(NONE);
  expect(hiddenBy(null, blocked, 300, 5, 1e5)).toBe('blocked');
  expect(hiddenBy(null, blocked, 300, 9, 1e5)).toBe(null);
});

test('the cache form keeps angles to a hundredth of a degree', () => {
  const back = decodeHorizon(JSON.parse(JSON.stringify(encodeHorizon(horizon))));
  expect(back.bands.length).toBe(horizon.bands.length);
  for (const az of [12.3, 99.489, 180.858]) expect(Math.abs(skylineAt(back, az) - skylineAt(horizon, az))).toBeLessThan(0.006);
  expect([...back.bands[3].at]).toEqual([...horizon.bands[3].at]);
});

test('decodeHorizon rejects corrupt cache payloads', () => {
  for (const bad of [null, {}, { azStep: 0.25, ranges: [], data: '' }, { azStep: 0, ranges: [[0, 10]], data: 'AAAA' }, { azStep: 0.25, ranges: [[0, 10]], data: 'AA==' }]) {
    expect(() => decodeHorizon(bad)).toThrow();
  }
});
