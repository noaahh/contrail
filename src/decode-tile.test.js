import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { despike } from './decode-tile.js';

test('despike replaces single altered pixels and leaves real slopes alone', () => {
  const size = 8, h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = 400 + x * 30 + y * 5;
  const clean = Float32Array.from(h);
  h[3 * size + 4] += 256; h[0] -= 256; h[7 * size + 7] += 512;
  despike(h, size);
  for (let i = 0; i < h.length; i++) assert.ok(Math.abs(h[i] - clean[i]) < 40, `pixel ${i}`);
  assert.deepEqual(Array.from(despike(Float32Array.from(clean), size)), Array.from(clean));
});
