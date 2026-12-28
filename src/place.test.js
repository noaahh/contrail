import { expect, test } from 'bun:test';
import { distance } from '../core/geo.js';
import { parseCoords, standing } from '../core/place.js';
import { fromHomeText } from '../core/words.js';
import { lastFix, locate, mayLocate, nextDevicePlace, sceneKey } from './place.js';

const config = {
  location: { lat: 47.3779, lon: 8.5403, alt: 420, eyeHeightM: 11 },
  radiusNm: 60, nearHomeNm: 15, blocked: [[0, 90, 20]], airports: [{ icao: 'LSZH' }],
};

test('distance is great-circle, Zurich to Geneva about 224 km', () => {
  expect(distance({ lat: 47.3779, lon: 8.5403 }, { lat: 46.2044, lon: 6.1432 }) / 1000).toBeCloseTo(224, -1);
  expect(distance(config.location, config.location)).toBe(0);
});

test('no place is home, as config.json says', () => {
  const c = standing(config, null);
  expect(c.location).toEqual(config.location);
  expect(c.blocked).toBe(config.blocked);
  expect(c.airports).toBe(config.airports);
  expect(c.where).toEqual({ atHome: true, away: false, dist: 0 });
  expect(c.query).toBeNull();
});

test('a place a few metres from home is home, with its height and blocked sky', () => {
  const c = standing(config, { kind: 'device', lat: 47.37795, lon: 8.54035 }, 1.7);
  expect(c.location).toEqual({ ...config.location, eyeHeightM: 1.7 });
  expect(c.blocked).toBe(config.blocked);
  expect(c.where.atHome).toBe(true);
});

test('across town: the place moves, the feed is still home\'s, the sky is open', () => {
  const c = standing(config, { kind: 'picked', lat: 47.42, lon: 8.6 });
  expect(c.location).toEqual({ lat: 47.42, lon: 8.6, alt: null, eyeHeightM: 11 });
  expect(c.blocked).toEqual([]);
  expect(c.airports).toBe(config.airports);
  expect(c.where.atHome).toBe(false);
  expect(c.where.away).toBe(false);
  expect(c.query).toBeNull();
});

test('in another city: away, the server is asked for that place', () => {
  const c = standing(config, { kind: 'device', lat: 46.204412, lon: 6.143212 });
  expect(c.where.away).toBe(true);
  expect(c.airports).toEqual([]);
  expect(c.query).toEqual({ lat: 46.20441, lon: 6.14321 });
});

test('without nearHomeNm from an older server, a quarter of the radius', () => {
  const { nearHomeNm, ...old } = config;
  expect(standing(old, { lat: 47.3779 + 14 / 60, lon: 8.5403 }).where.away).toBe(false); // 14 nm north
  expect(standing(old, { lat: 47.3779 + 16 / 60, lon: 8.5403 }).where.away).toBe(true);
});

test('the scene restarts only when where you stand or your height changes', () => {
  const a = sceneKey(standing(config, null)), b = sceneKey(standing(config, null, 1.7));
  expect(a).not.toBe(b);
  expect(sceneKey(standing(config, { lat: 47.37795, lon: 8.54035 }))).toBe(a);
});

test('coordinates as people paste them', () => {
  expect(parseCoords('47.3779, 8.5403')).toEqual({ lat: 47.3779, lon: 8.5403 });
  expect(parseCoords(' 47.3779 8.5403 ')).toEqual({ lat: 47.3779, lon: 8.5403 });
  expect(parseCoords('-33.86,151.21')).toEqual({ lat: -33.86, lon: 151.21 });
  expect(parseCoords('33.86° S, 70.5° W')).toEqual({ lat: -33.86, lon: -70.5 });
  expect(parseCoords('https://www.google.com/maps/place/x/@47.3779,8.5403,15z')).toEqual({ lat: 47.3779, lon: 8.5403 });
  expect(parseCoords('https://www.openstreetmap.org/?mlat=47.3779&mlon=8.5403#map=15/47.3779/8.5403')).toEqual({ lat: 47.3779, lon: 8.5403 });
  for (const bad of ['', 'Zurich', '95, 8', '47, 190', '47.3']) expect(parseCoords(bad)).toBeNull();
});

const geo = (result) => ({ getCurrentPosition: (ok, fail) => (result.code ? fail(result) : ok({ coords: result, timestamp: 5 })) });

test('locate gives the position and how sure it is', async () => {
  const nav = (state) => ({ permissions: { query: async () => ({ state }) } });
  expect([lastFix(), await mayLocate(nav('prompt')), await mayLocate(nav('granted')), await mayLocate({})]).toEqual([null, false, true, false]);
  expect(await locate(geo({ latitude: 47.1, longitude: 8.2, accuracy: 12.4 }), { secure: true })).toEqual({ lat: 47.1, lon: 8.2, accuracy: 12 });
  expect(lastFix()).toEqual({ lat: 47.1, lon: 8.2, accuracy: 12.4, at: 5 });
  expect(await mayLocate(nav('prompt'))).toBe(true); // it was allowed a moment ago
});

test('locate says why it cannot', async () => {
  await expect(locate(undefined)).rejects.toThrow('cannot tell');
  await expect(locate(geo({}), { secure: false })).rejects.toThrow('HTTPS');
  await expect(locate(geo({ code: 1 }), { secure: true })).rejects.toThrow('not allowed');
  await expect(locate(geo({ code: 3 }), { secure: true })).rejects.toThrow('could not be found');
});

test('a new GPS fix replaces the place only when sure and moved', () => {
  const old = { kind: 'device', lat: 47.3779, lon: 8.5403 };
  expect(nextDevicePlace(old, { lat: 47.38, lon: 8.55, accuracy: 900 })).toBeNull(); // Wi-Fi guess
  expect(nextDevicePlace(old, { lat: 47.3783, lon: 8.5403, accuracy: 20 })).toBeNull(); // 45 m: jitter
  expect(nextDevicePlace(old, { lat: 47.3779, lon: 8.5403 + 0.0015, accuracy: 150 })).toBeNull(); // 113 m, but only sure to 150 m
  const moved = nextDevicePlace(old, { lat: 47.39, lon: 8.5403, accuracy: 20 }, 5);
  expect(moved).toEqual({ kind: 'device', lat: 47.39, lon: 8.5403, accuracy: 20, at: 5 });
  expect(nextDevicePlace(null, { lat: 47.39, lon: 8.54, accuracy: 20 }, 5)?.kind).toBe('device');
});

test('malformed place or eye height falls back to home', () => {
  for (const bad of [{}, { kind: 'picked' }, { lat: 999, lon: 8 }, 'here']) {
    const c = standing(config, bad, 'tall');
    expect(c.location).toEqual(config.location);
    expect(c.where).toEqual({ atHome: true, away: false, dist: 0 });
    expect(c.query).toBeNull();
  }
});

test('distance from home in words', () => {
  expect(fromHomeText(340)).toBe('340 m from home');
  expect(fromHomeText(2449)).toBe('2.4 km from home');
  expect(fromHomeText(224310)).toBe('224 km from home');
});
