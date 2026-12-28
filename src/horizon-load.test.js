import { expect, test } from 'bun:test';
import { loadHorizon } from './horizon-load.js';
import { encodeHorizon, flatHorizon } from '../core/horizon.js';

const KEY = 'plane-gazing:horizon';
const geoid = { undulation: () => 0 };
const source = { url: 'https://tiles.example/{z}/{x}/{y}.webp', maximumLevel: 12, datum: 'geoid' };
const at = (lat, lon, datum = source.datum) => ({ location: { lat, lon, alt: null, eyeHeightM: 1.7 }, elevation: { ...source, datum } });
const idOf = (lat, lon, datum = source.datum) => [3, lat.toFixed(5), lon.toFixed(5), 1.7, null, source.url, 12, datum].join('|');
const store = (value) => {
  const m = new Map(value === undefined ? [] : [[KEY, JSON.stringify(value)]]);
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), raw: m };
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

const flatTile = async () => ({ heights: new Float32Array(16).fill(450), size: 4 });

test('changing elevation datum does not reuse a cached horizon', async () => {
  const storage = store([entry(47.3779, 8.5403, 410)]);
  let calls = 0;
  const h = await loadHorizon(at(47.3779, 8.5403, 'ellipsoid'), { undulation: () => 50 }, {
    storage, fetchFn: async () => { calls++; return new Response(new Uint8Array([1])); }, decode: flatTile,
  });
  expect(calls).toBeGreaterThan(0);
  expect(h.state).toBe('ready');
  expect(h.ground).toBe(450);
});

test('a horizon built with failed tiles is used but not cached', async () => {
  const storage = store(undefined);
  let n = 0;
  const h = await loadHorizon(at(47.3779, 8.5403), geoid, {
    storage, fetchFn: async () => (n++ === 0 ? new Response('', { status: 500 }) : new Response(new Uint8Array([1]))), decode: flatTile,
  });
  expect(h.state).toBe('ready');
  expect(storage.raw.has(KEY)).toBe(false);
});
