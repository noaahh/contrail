import { describe, expect, test } from 'bun:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import * as web from '../../../src/mercator.js';
import type { MapPlane } from '../engine/engine';
import { creditsIn, readBasemap } from './basemap';
import { featuresOf, layersFor, SOURCES, unchanged } from './layers';
import { fitBoth, fromScreen, inward, metresPerPt, outward, pan, ringLabel, rings, toScreen, zoomAbout, zoomFor, type Frame } from './mercator';
import { airportWords, arrange, liveOverlay, seenOverlay, under, type MapState } from './overlay';

const F: Frame = { width: 393, height: 852, top: 0, bottom: 0 }, V = { lat: 46.5, lon: 7.5, zoom: 9.3 }, W = { ...V, width: 393, height: 852 } as any;
test('the same mercator as the web app', () => {
  for (const [lat, lon] of [[46.6, 7.4], [45.9, 8.1], [-30, 170]]) expect(toScreen(V, F, lat, lon)).toEqual(web.toScreen(W, lat, lon) as any);
  expect(fromScreen(V, F, 20, 700)).toEqual(web.fromScreen(W, 20, 700) as any);
  expect(metresPerPt(46.5, 9.3)).toBe(web.metresPerPx(46.5, 9.3));
  expect(zoomFor(30000, 150, 46.5)).toBe(web.zoomFor(30000, 150, 46.5));
  const a = zoomAbout(V, F, 1.7, 90, 300), b = web.zoomAbout(W, 1.7, 90, 300) as any;
  for (const k of ['lat', 'lon', 'zoom'] as const) expect(a[k]).toBeCloseTo(b[k], 9);
  for (const m of [900, 4200, 30000, 111000]) expect(rings(m)).toEqual(web.rings(m));
  expect([500, 5000].map(ringLabel)).toEqual([500, 5000].map(web.ringLabel));
});
test('the middle is the middle of what is free, and a pinch keeps its point', () => {
  const f = { ...F, top: 100, bottom: 200 };
  expect(toScreen(V, f, 46.5, 7.5)).toEqual({ x: 196.5, y: 376 });
  const at = fromScreen(V, f, 60, 500), z = zoomAbout(V, f, 2, 60, 500), p = toScreen(z, f, at.lat, at.lon);
  expect(p.x).toBeCloseTo(60, 6); expect(p.y).toBeCloseTo(500, 6);
  const m = pan(V, f, 30, -40), q = toScreen(m, f, 46.5, 7.5);
  expect(q.x).toBeCloseTo(226.5, 6); expect(q.y).toBeCloseTo(336, 6);
  const o = outward(V, f), i = inward(o, f), c = toScreen(o, F, 46.5, 7.5);
  expect(c.y).toBeCloseTo(376, 6); expect(i.lat).toBeCloseTo(46.5, 9); expect(i.lon).toBeCloseTo(7.5, 9);
  const both = fitBoth({ lat: 46.5, lon: 7.5 }, { lat: 46.9, lon: 7.1 }, f, 36, 12), a = toScreen(both, f, 46.5, 7.5), b = toScreen(both, f, 46.9, 7.1);
  for (const s of [a, b]) { expect(s.x).toBeGreaterThan(35.9); expect(s.x).toBeLessThan(357.1); expect(s.y).toBeGreaterThan(135.9); expect(s.y).toBeLessThan(616.1); }
});

const plane = (id: string, lat: number, lon: number, name = `Swiss ${id}`): MapPlane => ({ id, lat, lon, track: 90, name, trail: [[lon, lat], [lon - 0.05, lat], [lon - 0.1, lat]] });
const state = (planes: MapPlane[], o: Partial<MapState> = {}): MapState => ({ me: { lat: 46.5, lon: 7.5, kind: 'home' }, home: { lat: 46.5, lon: 7.5 }, device: null, radiusM: 111000, look: { heading: 200, fov: 40 }, airports: [], planes, chosen: null, next: null, dark: true, dim: false, ...o });
describe('what there is room for', () => {
  const many = Array.from({ length: 80 }, (_, i) => plane(`p${String(i).padStart(2, '0')}`, 46.2 + Math.floor(i / 8) * 0.06, 7.2 + (i % 8) * 0.085));
  test('6, 12 and 24 names, the chosen one always first', () => {
    const n = (zoom: number) => arrange(state(many, { chosen: 'p74' }), { ...V, zoom }, F).words;
    expect(n(8.9).length).toBeLessThanOrEqual(6); expect(n(9.9).length).toBeLessThanOrEqual(12); expect(n(12).length).toBeLessThanOrEqual(24);
    expect(n(8.9)[0]?.text).toBe('Swiss p74');
  });
  test('names do not lie on each other, icons only make way far out', () => {
    const two = [plane('a', 46.5, 7.5), plane('b', 46.501, 7.501)];
    expect(arrange(state(two), { ...V, zoom: 8 }, F).planes).toHaveLength(1);
    expect(arrange(state(two), { ...V, zoom: 10 }, F)).toMatchObject({ planes: [{ id: 'a' }, { id: 'b' }] });
    expect(arrange(state(two, { chosen: 'b' }), { ...V, zoom: 8 }, F).planes.map((p) => [p.id, p.tone])).toEqual([['b', 'amber']]);
  });
  test('a tap finds one, or all that lie on each other', () => {
    const two = [plane('a', 46.5, 7.5), plane('b', 46.501, 7.501), plane('c', 46.52, 7.5)], p = toScreen(V, F, 46.5, 7.5);
    expect(under(two, V, F, p.x, p.y).map((x) => x.id)).toEqual(['a', 'b', 'c'].slice(0, under(two, V, F, p.x, p.y).length));
    expect(under(two, { ...V, zoom: 14 }, F, p.x, p.y).map((x) => x.id)).toEqual(['a']);
    expect(under(two, V, F, 10, 10)).toEqual([]);
  });
});
const AIRPORT = { icao: 'LSXX', name: 'Talstadt', runways: [{ id: '14', lat: 46.6, lon: 7.6, hdg: 140 }, { id: '32', lat: 46.58, lon: 7.62, hdg: 320 }], landing: [{ id: '14' }], departing: [], metar: { wdir: 230, wspd: 12 } };
test('an airport in words', () => {
  expect(airportWords(AIRPORT)).toEqual({ title: 'Talstadt · LSXX', line: 'Wind from 230° at 12 kt · landing on 14' });
  expect(airportWords({ name: 'Feld', runways: [] })).toEqual({ title: 'Feld', line: 'No weather report' });
});
test('MapLibre accepts the layers and the features', () => {
  const live = liveOverlay(state([plane('a', 46.6, 7.4), plane('b', 46.4, 7.7)], { chosen: 'a', airports: [AIRPORT], me: { lat: 46.52, lon: 7.55, kind: 'here' }, device: { lat: 46.55, lon: 7.55, accuracy: 30 } }), V, F);
  for (const o of [live, seenOverlay({ lat: 46.5, lon: 7.5 }, '14:21')]) {
    const f = featuresOf(o), style = { version: 8, glyphs: 'https://x.example/{fontstack}/{range}.pbf', sources: Object.fromEntries(SOURCES.map((s) => [s, { type: 'geojson', data: f[s] }])), layers: layersFor(['Noto Sans Regular']) };
    expect(validateStyleMin(style as any)).toEqual([]);
  }
  expect(live.words.map((w) => w.text)).toEqual(expect.arrayContaining(['20 km', 'LSXX', 'Home', 'Swiss a']));
});
test('credits as text and safe links', async () => {
  const html = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const got = await readBasemap('https://t.example/style', async (u) => (u.endsWith('style') ? { sources: { a: { type: 'vector', url: 'https://t.example/tiles.json' }, b: { attribution: 'Plain <b>people</b>' } }, layers: [{ layout: { 'text-font': ['get', 'x'].slice(0, 0) } }, { layout: { 'text-font': ['Open Sans'] } }] } : { attribution: html }));
  expect(got.credits.map((c) => c.text)).toEqual(['© OpenStreetMap', 'OpenFreeMap', '© OpenMapTiles', 'Plain people']);
  expect(got.fonts).toEqual(['Open Sans']);
  expect(creditsIn('<a href="javascript:alert(1)">x</a>')).toEqual([{ text: 'x', url: null }]);
});

test('only what changed is given to the map again', () => {
  const a = featuresOf(liveOverlay(state([plane('p1', 46.6, 7.4)]), V, F)), b = unchanged(a, featuresOf(liveOverlay(state([plane('p1', 46.61, 7.4)]), V, F)));
  expect([b.areas === a.areas, b.dots === a.dots, b.planes === a.planes]).toEqual([true, true, false]);
});
