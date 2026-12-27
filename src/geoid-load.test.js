import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { GEOID_URL, loadGeoid } from './geoid-load.js';

test('loadGeoid unpacks the gzip file, or takes it already unpacked', async () => {
  const bytes = await Bun.file(GEOID_URL).bytes();
  const answer = (b) => async () => new Response(b);
  const zipped = await loadGeoid('x', answer(bytes));
  const plain = await loadGeoid('x', answer(Bun.gunzipSync(bytes)));
  for (const g of [zipped, plain]) assert.ok(Math.abs(g.undulation(47.3779, 8.5403) - 47.7159) < 0.5);
  await assert.rejects(loadGeoid('x', async () => new Response(null, { status: 404 })), /404/);
  await assert.rejects(loadGeoid('x', answer(new Uint8Array(10))), /not a geoid grid/);
});
