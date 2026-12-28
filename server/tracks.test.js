import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FLIGHT_MS, unpackText } from '../core/tracks.js';
import { FLOWN, unpackCells } from '../core/heat.js';
import { DAY_MS } from '../core/time.js';
import { fromText } from '../core/varint.js';
import { openDb } from './db.js';
import { createTracks } from './tracks.js';

const root = mkdtempSync(join(tmpdir(), 'tracks-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const T = 1_800_000_000_000, garden = { id: 'garden', own: true }, net = { id: 'net', own: false };
const folder = () => join(root, String(n++));
const make = (o) => createTracks({ dir: null, now: () => T, ...o });
// A plane circling, so that its track has points: s seconds after t0.
const plane = (s, more = {}, t0 = T) => ({ hex: '4b1805', flight: 'SWR8 ', r: 'HB-JCA', t: 'BCS3', alt_baro: 9000 + s * 10, pos_at: t0 + s * 1000, lat: 47.4 + 0.03 * Math.sin(s / 20), lon: 8.5 + 0.04 * Math.cos(s / 20), ...more });
const fly = (t, from, to, more, source = garden, t0 = T) => { for (let s = from; s < to; s++) t.observe([plane(s, more, t0)], source); };
const kept = (t, q = {}) => t.list(q).tracks;

test('one track per flight and source, with who it was and where it went', () => {
  const t = make();
  t.observe([plane(0, { flight: undefined, r: undefined })], garden);
  fly(t, 1, 200); fly(t, 0, 200, {}, net);
  const [a, b] = kept(t);
  expect([a.src, b.src].sort()).toEqual(['garden', 'net']);
  expect(kept(t, { src: 'garden' })).toEqual([expect.objectContaining({ own: true, hex: '4b1805', callsign: 'SWR8', registration: 'HB-JCA', type: 'BCS3', from: T, to: T + 199000 })]);
  const points = unpackText(kept(t, { src: 'garden' })[0].data);
  expect(points.length).toBe(kept(t, { src: 'garden' })[0].points);
  expect(points.at(-1).t).toBe(T + 199000);
  expect(points.length).toBeLessThan(60);
});

test('another callsign or a long silence begins another track; the ground and a single report leave none', () => {
  const t = make();
  fly(t, 0, 60); fly(t, 60, 120, { flight: 'SWR9' }); fly(t, 120 + FLIGHT_MS / 1000, 200 + FLIGHT_MS / 1000, { flight: 'SWR9' });
  t.observe([plane(0, { hex: 'aaaaaa', alt_baro: 'ground' }), plane(0, { hex: 'bbbbbb' })], garden);
  fly(t, 0, 5, { hex: 'aaaaaa', alt_baro: 'ground' });
  expect(kept(t).map((x) => x.callsign)).toEqual(['SWR9', 'SWR9', 'SWR8']);
});

test('after a restart the same flight goes on in the same track', () => {
  const dir = folder(), a = make({ dir });
  fly(a, 0, 100); a.stop();
  const b = make({ dir });
  fly(b, 110, 200);
  expect(kept(b).map((x) => [x.from, x.to])).toEqual([[T, T + 199000]]);
  fly(b, 200, 260, { flight: 'SWR9' });
  expect(kept(b).length).toBe(2);
  b.stop();
});

test('by time, by aircraft, and a limit that says so', () => {
  const t = make();
  fly(t, 0, 60); fly(t, 600, 660, { hex: 'cccccc' });
  expect(kept(t, { since: T + 300000 }).map((x) => x.hex)).toEqual(['cccccc']);
  expect(kept(t, { until: T + 300000 }).map((x) => x.hex)).toEqual(['4b1805']);
  expect(kept(t, { hex: 'CCCCCC' }).length).toBe(1);
  expect(t.list({ limit: 1 }).more).toBe(true);
  expect(t.list({ limit: 2 }).more).toBe(false);
});

// Fifty flights a day apart, the last one now.
function old(dir) {
  const t = make({ dir });
  for (let d = 49; d >= 0; d--) for (let i = 0; i < 20; i++) fly(t, 0, 300, { hex: `a${i}` }, garden, T - d * DAY_MS - 300000);
  t.settle();
  return t;
}

test('compacting thins the old ones, saves about what was said, and is done once', async () => {
  const t = old(null), before = T - 30 * DAY_MS, was = t.usage({ before });
  expect(was.ages.map((a) => a.tracks)).toEqual([140, 460, 400, 0, 0]);
  expect(was.older).toMatchObject({ tracks: 400, fine: 400, compacted: 0 });
  expect(await t.compact(before)).toEqual({ tracks: 400, more: false });
  const is = t.usage({ before }), saved = was.older.bytes - is.older.bytes;
  expect(is.older).toMatchObject({ tracks: 400, fine: 0, compacted: 400, saves: 0 });
  expect(saved).toBeGreaterThan(was.older.bytes * 0.2);
  expect(Math.abs(saved - was.older.saves)).toBeLessThan(saved * 0.1);
  expect(is.ages.slice(0, 2)).toEqual(was.ages.slice(0, 2));
  expect(await t.compact(before)).toEqual({ tracks: 0, more: false });
});

test('a few flights that circled for hours count in what compacting saves', async () => {
  const t = make(), long = (s) => ({ lat: 47.4 + 0.05 * Math.sin(s / 40), lon: 8.5 + 0.05 * Math.cos(s / 40), alt_baro: 9000 });
  for (let i = 0; i < 400; i++) fly(t, 0, 2, { hex: `s${i}` }, garden, T - DAY_MS);
  for (let s = 0; s < 6000; s++) t.observe([plane(s, { hex: 'circle', ...long(s) }, T - 2 * DAY_MS)], garden);
  const { older } = t.usage({ before: T });
  await t.compact(T);
  const saved = older.bytes - t.usage({ before: T }).older.bytes;
  expect(saved).toBeGreaterThan(500);
  expect(Math.abs(saved - older.saves)).toBeLessThan(saved * 0.1);
});

test('deleting takes the old ones only, and gives the disk back', async () => {
  const dir = folder(), t = old(dir), size = () => statSync(join(dir, 'tracks.sqlite')).size;
  await t.compact(1); // writes everything to the file itself
  const was = size();
  expect(await t.remove(T - 7 * DAY_MS)).toEqual({ tracks: 860, more: false });
  expect(t.usage().ages.map((a) => a.tracks)).toEqual([140, 0, 0, 0, 0]);
  expect(size()).toBeLessThan(was / 3);
  expect(t.usage().disk).toBe(size());
  t.stop();
});

test('a long job stops after a while and says there is more', async () => {
  let now = T;
  const t = make({ now: () => (now += 600), workMs: 1000 });
  for (let i = 0; i < 250; i++) fly(t, 0, 3, { hex: `b${i}` }, garden, T - DAY_MS);
  expect(await t.compact(T)).toEqual({ tracks: 100, more: true });
  expect(await t.compact(T)).toEqual({ tracks: 100, more: true });
  expect((await t.compact(T)).tracks).toBe(50);
});

test('a flight deleted while it goes on begins a new track', async () => {
  const t = make();
  fly(t, 0, 100); await t.remove(T + 100000); fly(t, 100, 160);
  expect(kept(t).map((x) => [x.from, x.to])).toEqual([[T + 100000, T + 159000]]);
});

const heat = (t, q = {}) => unpackCells(fromText(t.heat({ days: 0, ...q }).cells), FLOWN.width);
const most = (cells) => Math.max(0, ...[...cells.values()].map((c) => c.reduce((a, b) => a + b)));

test('finished flights go into the heatmap once, the same flight of two sources counts as one', async () => {
  const t = make(), then = T - 3600000;
  for (const src of [garden, net]) for (const hex of ['aaaaaa', 'bbbbbb', 'cccccc']) fly(t, 0, 200, { hex }, src, then);
  t.settle(); await t.countAll(T); await t.countAll(T);
  expect(most(heat(t))).toBe(3);
  expect(most(heat(t, { src: 'garden' }))).toBe(3);
  expect(heat(t, { src: 'nobody' }).size).toBe(0);
  expect(t.heat({ days: 0 }).sources).toEqual(['garden', 'net']);
  expect(heat(t, { days: 1 }).size).toBeGreaterThan(0);
  expect(heat(t, { days: 1, now: T + 3 * DAY_MS }).size).toBe(0);
  t.stop();
});

test('the heatmap outlives deleted tracks, also ones it had not counted yet', async () => {
  const t = old(null);
  expect(heat(t).size).toBe(0);
  await t.remove(T - 30 * DAY_MS);
  expect(kept(t).length).toBe(600);
  expect(most(heat(t))).toBe(400);
  await t.countAll(T);
  expect(most(heat(t))).toBe(1000);
  expect(t.usage().heat).toBeGreaterThan(0);
  t.stop();
});

test('tracks from before there was a heatmap are counted after an update', async () => {
  const dir = folder(), a = make({ dir });
  fly(a, 0, 200, {}, garden, T - 3600000); a.stop();
  const db = openDb(dir, { file: 'tracks.sqlite', migrations: [] });
  db.exec('DROP TABLE heat; DROP INDEX tracks_uncounted; ALTER TABLE tracks DROP COLUMN counted; PRAGMA user_version = 1'); db.close();
  const b = make({ dir });
  b.start(); await Bun.sleep(20);
  expect(most(heat(b))).toBe(1);
  b.stop();
});
