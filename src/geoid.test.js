import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createGeoid, GEOID_URL, loadGeoid, parseGeoid } from './geoid.js';

const file = () => Bun.file(GEOID_URL).bytes();
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

// EGM2008 undulations from GeographicLib's GeoidEval (egm2008-1 grid, i.e. 1' resolution), queried
// with its online calculator https://geographiclib.sourceforge.io/cgi-bin/GeoidEval on 2026-12-11.
// The first point is the man page example (Timbuktu, where it also documents EGM96 = 28.7068 m).
// Bilinear interpolation in the shipped 30' grid is within 0.5 m of these.
const REFERENCE = [
  ['Timbuktu', 16.77583, -3.00944, 28.7881],
  ['Zurich main station', 47.3779, 8.5403, 47.7159],
  ['Mount Everest', 27.9881, 86.925, -28.4939],
  ['Indian Ocean low', 4.7, 78.8, -106.8991],
  ['New Guinea high', -4.5, 147.5, 78.6084],
  ['San Francisco airport', 37.6189, -122.375, -32.2752],
  ['Kathmandu airport', 27.6966, 85.3591, -47.9163],
  ['Sydney airport', -33.9461, 151.1772, 22.0914],
  ['near the South Pole', -89.9, 0, -30.045],
  ['Reykjavik', 64.1, -21.9, 66.4858],
  ['Lima', -12, -77.1, 23.2948],
];

test('the shipped EGM2008 grid matches published undulations within 0.5 m', async () => {
  const geoid = parseGeoid(Bun.gunzipSync(await file()));
  for (const [name, lat, lon, n] of REFERENCE) near(geoid.undulation(lat, lon), n, 0.5, name);
});

test('loadGeoid unpacks the gzip file, or takes it already unpacked', async () => {
  const bytes = await file();
  const answer = (b) => async () => new Response(b);
  const zipped = await loadGeoid('x', answer(bytes));
  const plain = await loadGeoid('x', answer(Bun.gunzipSync(bytes)));
  for (const g of [zipped, plain]) near(g.undulation(47.3779, 8.5403), 47.7159, 0.5, 'Zurich');
  await assert.rejects(loadGeoid('x', async () => new Response(null, { status: 404 })), /404/);
  await assert.rejects(loadGeoid('x', answer(new Uint8Array(10))), /not a geoid grid/);
});

test('bilinear between nodes, wrapping at 180 degrees, clamped at the poles', () => {
  // 3 rows (90, 0, -90) x 4 columns (-180, -90, 0, 90)
  const g = createGeoid(3, 4, Float32Array.from([0, 0, 0, 0, 10, 20, 30, 40, 5, 5, 5, 5]));
  assert.equal(g.undulation(0, 0), 30);
  assert.equal(g.undulation(0, -45), 25);
  assert.equal(g.undulation(0, 135), 25); // between 90E (40) and 180 (= -180, 10)
  assert.equal(g.undulation(0, 180), 10);
  assert.equal(g.undulation(0, -180), 10);
  assert.equal(g.undulation(0, 540), 10);
  assert.equal(g.undulation(45, 0), 15);
  assert.equal(g.undulation(90, 12), 0);
  assert.equal(g.undulation(-90, 12), 5);
  assert.equal(g.undulation(-95, 12), 5);
});
