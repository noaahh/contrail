import { expect, test } from 'bun:test';
import { loadHorizon } from './horizon-load.js';
import { encodeHorizon, flatHorizon } from '../core/horizon.js';

const KEY = 'plane-gazing:horizon';
const geoid = { undulation: () => 0 };
const source = { url: 'https://tiles.example/{z}/{x}/{y}.webp', maximumLevel: 12, datum: 'geoid' };
const at = (lat, lon) => ({ location: { lat, lon, alt: null, eyeHeightM: 1.7 }, elevation: source });
const idOf = (lat, lon) => [3, lat.toFixed(5), lon.toFixed(5), 1.7, null, source.url, 12].join('|');
const store = (value) => {
  const m = new Map([[KEY, JSON.stringify(value)]]);
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};
const entry = (lat, lon, ground) => ({ id: idOf(lat, lon), ground, horizon: encodeHorizon(flatHorizon(1.7)) });

test('a horizon kept for any of the last places is used without building it again', async () => {
  const storage = store([entry(46.2, 6.14, 380), entry(47.3779, 8.5403, 410)]);
  const h = await loadHorizon(at(47.3779, 8.5403), geoid, { storage });
  expect(h.state).toBe('ready');
  expect(h.ground).toBe(410);
});

test('the single horizon kept before still counts', async () => {
  const h = await loadHorizon(at(47.3779, 8.5403), geoid, { storage: store(entry(47.3779, 8.5403, 410)) });
  expect(h.ground).toBe(410);
});

test('a corrupt cached horizon is discarded instead of returned', async () => {
  const bad = [{ id: idOf(47.3779, 8.5403), ground: 410, horizon: { azStep: 0.25, ranges: [], data: '' } }];
  const ac = new AbortController();
  ac.abort();
  const h = await loadHorizon(at(47.3779, 8.5403), geoid, { storage: store(bad), signal: ac.signal });
  expect(h.state).toBe('flat');
  expect(h.horizon.bands.length).toBeGreaterThan(0);
});
