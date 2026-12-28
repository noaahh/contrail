import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { flatHorizon } from '../core/horizon.js';
import { MINUTE } from '../core/health.js';
import { NO_GEOID } from '../core/geoid.js';
import { HEARD, squareAt, unpackCells } from '../core/heat.js';
import { RANGES } from '../core/reception.js';
import { fromText } from '../core/varint.js';
import { createStation } from './station.js';

const dir = mkdtempSync(join(tmpdir(), 'station-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const T = Math.floor(1_800_000_000_000 / MINUTE) * MINUTE;
const location = { lat: 47.3779, lon: 8.5403, alt: 408, eyeHeightM: 1.7 };
const sources = [{ id: 'garden', own: true, can: { reception: true } }, { id: 'net', own: false, can: {} }];
const horizon = { geoid: () => NO_GEOID, state: () => 'ready', use: (fn) => fn({ horizon: flatHorizon(1.7), ground: 408 }) };
const make = (o) => createStation({ dir: null, config: { location, blocked: [] }, sources, horizon, compare: () => [], now: () => T, ...o });
const pull = (s, i, now, more) => s.pulled({ source: sources[i], now, error: null, aircraft: [1, 2], reception: [1, 2, 3], stats: {}, ...more });
const north = (hex, km, by) => ({ hex, at: { lat: location.lat + km / 111.19, lon: location.lon, alt_baro: 36000, gs: 0, track: 0, pos_at: T }, by });

test('a minute at a time: means of what answered, failures counted, and a source nobody asked', () => {
  const s = make();
  pull(s, 0, T + 1000, { stats: { msgRate: 100 } });
  pull(s, 0, T + 2000, { stats: { msgRate: 200, cpu: 4 }, reception: [1] });
  pull(s, 0, T + 3000, { error: '503' });
  const { since, by } = s.health({ from: T, to: T + 61000, step: MINUTE });
  expect(since).toBe(T);
  expect(by.garden).toEqual([{ t: T, polls: 3, fails: 1, planes: 2, heard: 2, msgRate: 150, noise: null, cpu: 4 }]);
  expect(by.net).toEqual([{ t: T, polls: 0, fails: 0, planes: null, heard: null, msgRate: null, noise: null, cpu: null }]);
});

test('steps longer than a minute, and a restart within one, add up', () => {
  const a = make({ dir });
  pull(a, 0, T); pull(a, 0, T + MINUTE, { error: 'x' }); a.stop();
  const b = make({ dir });
  pull(b, 0, T + MINUTE + 9000);
  expect(b.health({ from: T, to: T + 2 * MINUTE, step: MINUTE }).by.garden.map((r) => [r.polls, r.fails])).toEqual([[1, 0], [2, 1]]);
  expect(b.health({ from: T, to: T + 2 * MINUTE, step: 5 * MINUTE }).by.garden.map((r) => [r.polls, r.fails, r.planes])).toEqual([[3, 1, 2]]);
  b.stop();
  expect(readdirSync(dir)).toContain('station.sqlite');
});

test('a look counts what was heard, and what the network knew was there', () => {
  const heard = { posAt: T, heardAt: T - 1000, level: -13 }, net = { posAt: T - 5000 };
  const s = make({ compare: () => [
    north('both', 30, { garden: heard, net }), north('mine', 30, { garden: heard }), north('missed', 150, { net }),
    north('stale', 30, { garden: { heardAt: T - 40000 }, net: { posAt: T - 40000 } }), { hex: 'mute', at: null, by: { garden: { heardAt: T } } },
  ] });
  s.look(T); s.look(T);
  const { cells, levels } = s.reception({ days: 1 }).by.garden;
  expect(cells.map(([az, , range, ...n]) => [az, RANGES[range].name, ...n])).toEqual([[0, '100 to 200 km', 0, 2, 0], [0, '25 to 50 km', 4, 2, 2]]); // the far one stands lower
  expect(levels).toEqual([[0, 3, -7, 4]]);
  expect(s.reception({ days: 1 }).home).toEqual({ lat: location.lat, lon: location.lon, eye: 408 + 1.7, sea: 0 });
  expect(s.reception({ days: 1, now: T + 3 * 86400000 }).by.garden.cells).toEqual([]);
  expect(s.reception({ days: 0, now: T + 3 * 86400000 }).by.garden.cells.length).toBe(2);
});

test('the same counts on the ground, kept over a restart', () => {
  const at = join(dir, 'ground'), net = { posAt: T }, compare = () => [north('both', 30, { garden: { heardAt: T, level: -13 }, net }), north('missed', 150, { net })];
  const a = make({ dir: at, compare }); a.look(T); a.stop();
  const b = make({ dir: at, compare }); b.look(T);
  const { by, since } = b.ground({ days: 1 }), cells = unpackCells(fromText(by.garden), HEARD.width), square = (km) => cells.get(squareAt(location.lat + km / 111.19, location.lon, HEARD.level));
  expect([cells.size, square(30), square(150)]).toEqual([2, [2, 2, 2], [0, 2, 0]]);
  expect(since).toMatch(/^\d{4}-/);
  expect(unpackCells(fromText(b.ground({ days: 1, now: T + 3 * 86400000 }).by.garden), HEARD.width).size).toBe(0);
  b.stop();
});
