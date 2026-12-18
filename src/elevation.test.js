import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createSampler, sampleAt, tileAt, tilesAround, tileUrl } from './elevation.js';
import { decodeTerrarium } from './terrarium.js';
import { buildHorizon } from './horizon-build.js';

const near = (a, b, tol = 1e-4, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} vs ${b}`);

// Terrarium pixel for a height, as the tile servers encode it.
const encode = (m) => {
  const v = m + 32768;
  return [Math.floor(v / 256), Math.floor(v) % 256, Math.round((v - Math.floor(v)) * 256), 255];
};

test('Terrarium decode: R * 256 + G + B / 256 - 32768', () => {
  const px = Uint8ClampedArray.from([128, 0, 0, 255, 0, 0, 0, 255, 128, 100, 128, 255, 162, 144, 220, 255]);
  assert.deepEqual([...decodeTerrarium(px)], [0, -32768, 100.5, 8848.859375]);
  for (const m of [-10994, -0.5, 0, 0.25, 432, 4808.75]) assert.equal(decodeTerrarium(Uint8ClampedArray.from(encode(m)))[0], m);
});

test('tile URLs and web mercator tiles', () => {
  assert.equal(tileUrl('https://t.example/{z}/{x}/{y}.webp', 12, 2145, 1434), 'https://t.example/12/2145/1434.webp');
  assert.deepEqual(tileAt(0, 0, 1), { x: 1, y: 1, u: 0, v: 0 });
  const t = tileAt(8.5403, 47.3779, 12);
  assert.deepEqual([t.x, t.y], [2145, 1434]);
});

test('point samples between pixel centres are bilinear', () => {
  const h = Float32Array.from([0, 10, 20, 30]);
  assert.equal(sampleAt(h, 2, 0.5, 0.5), 15);
  assert.equal(sampleAt(h, 2, 1, 0), 10);
  assert.equal(sampleAt(h, 2, -0.5, 0), -5); // half a pixel outside: extended along the slope
});

test('tiles around a place cover the circle, and the sampler takes the finest level it has', () => {
  const ring = tilesAround(47.3779, 8.5403, 6000, 12);
  assert.ok(ring.length >= 4 && ring.length <= 9, `${ring.length}`);
  assert.ok(ring.some((t) => t.x === 2145 && t.y === 1434));
  const flat = (m) => ({ heights: new Float32Array(16).fill(m), size: 4 });
  const t9 = tileAt(8.5403, 47.3779, 9), t12 = tileAt(8.5403, 47.3779, 12);
  const tiles = new Map([[`9/${t9.x}/${t9.y}`, flat(500)], [`12/${t12.x}/${t12.y}`, flat(408)]]);
  const at = createSampler(tiles, [12, 9]);
  assert.equal(at(47.3779, 8.5403), 408);
  assert.equal(at(47.3779, 8.5403, 9), 500);
  assert.ok(Number.isNaN(at(10, 10)));
  assert.equal(at(47.3779, 8.5403), 408); // back in the first tile after another
});

// A fake tile server: flat ground at 400 m everywhere, one tile missing (404), one failing.
const place = { lat: 47.3779, lon: 8.5403, eyeHeightM: 1.7, source: { url: 'https://t.example/{z}/{x}/{y}.webp', maximumLevel: 12 } };
const flatTile = () => ({ heights: new Float32Array(16).fill(400), size: 4 });

test('buildHorizon: the ground under you and a horizon just below level over flat land', async () => {
  let asked = 0;
  const fetchFn = async (url) => {
    asked++;
    if (url.endsWith('/7/66/44.webp')) return { status: 404, ok: false };
    if (url.endsWith('/7/68/45.webp')) return { status: 500, ok: false };
    return { status: 200, ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
  };
  const r = await buildHorizon(place, { fetchFn, decode: async () => flatTile() });
  assert.ok(asked > 15 && asked < 40, `${asked} tiles`);
  assert.equal(r.ground, 400);
  assert.equal(r.failed, 1);
  const near0 = r.horizon.bands[0].angle[0];
  assert.ok(near0 < 0 && near0 > -1, `${near0}`); // the ground falls away from 1.7 m eyes
  const given = await buildHorizon({ ...place, ground: 420 }, { fetchFn, decode: async () => flatTile() });
  assert.equal(given.ground, 420);
});

test('buildHorizon: no tiles at all is an error the loader turns into a flat horizon', async () => {
  const fetchFn = async () => { throw new Error('offline'); };
  await assert.rejects(buildHorizon(place, { fetchFn, decode: async () => flatTile() }), /unavailable/);
});

test('despike replaces single altered pixels and leaves real slopes alone', async () => {
  const { despike } = await import('./elevation.js');
  const size = 8, h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = 400 + x * 30 + y * 5;
  const clean = Float32Array.from(h);
  h[3 * size + 4] += 256; h[0] -= 256; h[7 * size + 7] += 512;
  despike(h, size);
  for (let i = 0; i < h.length; i++) assert.ok(Math.abs(h[i] - clean[i]) < 40, `pixel ${i}`);
  assert.deepEqual(Array.from(despike(Float32Array.from(clean), size)), Array.from(clean));
});
