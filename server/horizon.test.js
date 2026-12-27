import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { validateConfig } from './config.js';
import { createHorizon, decodePng, decodeTile, readGeoid } from './horizon.js';
import { skylineAt } from '../core/horizon.js';

const geoid = readGeoid();
const chunk = (type, body) => { // the reader does not check the checksum, but Bun.Image does
  const b = Buffer.concat([Buffer.from(type, 'latin1'), body]), out = Buffer.alloc(8);
  out.writeUInt32BE(body.length, 0); out.writeUInt32BE(Bun.hash.crc32(b), 4);
  return Buffer.concat([out.subarray(0, 4), b, out.subarray(4)]);
};
// `rows`: one [filter, ...bytes] per line.
function png(width, colour, rows) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(rows.length, 4); head[8] = 8; head[9] = colour;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(rows.flat()))), chunk('IEND', Buffer.alloc(0))]);
}

test('decodePng undoes every filter', () => {
  const { width, height, rgba } = decodePng(png(2, 2, [
    [0, 10, 20, 30, 40, 50, 60], [1, 1, 2, 3, 1, 1, 1], [2, 1, 1, 1, 250, 1, 1], [3, 0, 0, 0, 0, 0, 0], [4, 1, 1, 1, 1, 1, 1],
  ]));
  assert.deepEqual([width, height], [2, 5]);
  assert.deepEqual([...rgba], [
    10, 20, 30, 255, 40, 50, 60, 255,
    1, 2, 3, 255, 2, 3, 4, 255,
    2, 3, 4, 255, 252, 4, 5, 255, // 250 + 2 stays below 256
    1, 1, 2, 255, 126, 2, 3, 255,
    2, 2, 3, 255, 127, 3, 4, 255,
  ]);
  assert.throws(() => decodePng(png(1, 0, [[0, 1]])), /unexpected PNG format/);
});

test('a lossless WebP tile gives the exact heights', async () => {
  const m = (h) => { const v = h + 32768; return [v >> 8, v & 255, (v % 1) * 256]; };
  const tile = png(2, 2, [[0, ...m(408.5), ...m(-3)], [0, ...m(4634), ...m(0)]]);
  const { heights, size } = await decodeTile(await new Bun.Image(tile).webp({ lossless: true }).bytes());
  assert.equal(size, 2);
  assert.deepEqual([...heights], [408.5, -3, 4634, 0]);
});

// Flat land at 500 m, with a wall of 3000 m in the tiles east of the one home is in.
const SIZE = 16, HOMEX = 8.5403;
function setup(over = {}, dataDir = mkdtempSync(join(tmpdir(), 'contrail-horizon-'))) {
  const config = { ...validateConfig({ location: { lat: 47.3779, lon: HOMEX }, ...over.config }), dataDir };
  const calls = [], ready = [];
  let clock = 0;
  const h = createHorizon(config, {
    geoid, now: () => clock, onReady: (r) => ready.push(r),
    fetch: async (url, init) => { calls.push({ url, init }); return over.fetch ? over.fetch(url) : new Response(url); },
    decode: async (bytes) => {
      const [z, x] = new TextDecoder().decode(bytes).match(/(\d+)\/(\d+)\/\d+/).slice(1).map(Number);
      return { heights: new Float32Array(SIZE * SIZE).fill(x > Math.floor(((HOMEX + 180) / 360) * 2 ** z) ? 3000 : 500), size: SIZE };
    },
  });
  return { h, calls, ready, dataDir, later: (ms) => { clock += ms; } };
}

test('built once from the tiles, kept in the data directory, and read back from there', async () => {
  const a = setup();
  assert.equal(a.h.state(), 'loading');
  assert.equal(a.calls.length, 0, 'nothing before it is asked for');
  await Promise.all([a.h.get(), a.h.get()]);
  assert.equal(a.h.state(), 'ready');
  assert.equal(new Set(a.calls.map((c) => c.url)).size, a.calls.length);
  assert.ok(a.calls[0].init.headers['User-Agent']);
  const [{ horizon, ground }] = a.ready;
  assert.ok(Math.abs(ground - 500 - geoid.undulation(47.3779, HOMEX)) < 1e-6);
  assert.ok(skylineAt(horizon, 90) > 3 && skylineAt(horizon, 270) < 1, `${skylineAt(horizon, 90)} ${skylineAt(horizon, 270)}`);

  const b = setup({}, a.dataDir);
  await b.h.get();
  assert.equal(b.calls.length, 0);
  assert.equal(b.ready[0].ground, ground);
  for (const az of [0, 45, 90, 180, 270]) assert.ok(Math.abs(skylineAt(b.ready[0].horizon, az) - skylineAt(horizon, az)) < 0.05, `${az}`);

  const moved = setup({ config: { location: { lat: 47.3779, lon: HOMEX, eyeHeightM: 11 } } }, a.dataDir);
  await moved.h.get();
  assert.ok(moved.calls.length > 0, 'another eye height: worked out again');
});

test('without elevation data the horizon is flat, and tried again after half an hour', async () => {
  const s = setup({ fetch: () => { throw new Error('offline'); } });
  await s.h.get();
  assert.equal(s.h.state(), 'flat');
  assert.equal(existsSync(join(s.dataDir, 'horizon.json')), false);
  const n = s.calls.length;
  await s.h.get();
  assert.equal(s.calls.length, n);
  s.later(30 * 60000);
  await s.h.get();
  assert.equal(s.calls.length, 2 * n);
});

test('a horizon with holes is used but not kept', async () => {
  let n = 0;
  const s = setup({ fetch: (url) => (/\/7\//.test(url) && n++ === 0 ? new Response('', { status: 500 }) : new Response(url)) });
  await s.h.get();
  assert.equal(s.h.state(), 'ready');
  assert.equal(existsSync(join(s.dataDir, 'horizon.json')), false);
  s.later(30 * 60000);
  await s.h.get();
  assert.equal(s.ready.length, 2);
  assert.ok(JSON.parse(readFileSync(join(s.dataDir, 'horizon.json'), 'utf8')).horizon);
});

test('elevation switched off: no tiles, no horizon', async () => {
  const s = setup({ config: { elevation: null } });
  await s.h.get();
  assert.deepEqual([s.h.state(), s.calls.length, s.ready.length], ['none', 0, 0]);
});
