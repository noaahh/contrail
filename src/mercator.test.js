import { expect, test } from 'bun:test';
import { fromScreen, metresPerPx, ringLabel, rings, toScreen, worldX, worldY, zoomAbout, zoomFor } from './mercator.js';

const view = { lat: 47.3779, lon: 8.5403, zoom: 10, width: 1280, height: 800 };

test('the centre is in the middle, north is up, east is right', () => {
  const c = toScreen(view, view.lat, view.lon);
  expect(c.x).toBeCloseTo(640, 9); expect(c.y).toBeCloseTo(400, 9);
  expect(toScreen(view, view.lat + 0.1, view.lon).y).toBeLessThan(400);
  expect(toScreen(view, view.lat, view.lon + 0.1).x).toBeGreaterThan(640);
});

test('MapLibre convention: zoom 0 is one 512 px tile', () => {
  expect(worldX(180, 0)).toBe(512); expect(worldY(0, 0)).toBeCloseTo(256, 9);
});

test('screen and back', () => {
  const p = fromScreen(view, 100, 700), q = toScreen(view, p.lat, p.lon);
  expect(q.x).toBeCloseTo(100, 6); expect(q.y).toBeCloseTo(700, 6);
});

test('scale: zoomFor and metresPerPx agree', () => {
  const z = zoomFor(40000, 300, 47.4);
  expect(metresPerPx(47.4, z) * 300).toBeCloseTo(40000, 3);
});

test('zooming keeps the point under the pointer still', () => {
  const at = fromScreen(view, 300, 200), z = zoomAbout(view, 2, 300, 200), p = toScreen(z, at.lat, at.lon);
  expect(z.zoom).toBeCloseTo(11, 9); expect(p.x).toBeCloseTo(300, 6); expect(p.y).toBeCloseTo(200, 6);
  expect(zoomAbout(view, 1e6, 0, 0).zoom).toBe(16);
});

test('range rings in round steps', () => {
  expect(rings(40000)).toEqual([10000, 20000, 30000, 40000]);
  expect(rings(9000)).toEqual([5000]);
  expect(rings(120000)).toEqual([50000, 100000]);
  expect(ringLabel(20000)).toBe('20 km'); expect(ringLabel(500)).toBe('500 m');
});
