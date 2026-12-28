import { describe, expect, test } from 'bun:test';
import { MINUTE, nowState, spanOf, steps, stretches } from './health.js';
import { cellOf, EL_EDGES, elShare, FEW, levelCell, levelColumns, shareOf, sumCells } from './reception.js';

const T = 1_800_000_000_000;

describe('reception', () => {
  test('cells: north wraps, the zenith and below the horizon are in, and rows have equal height', () => {
    expect(cellOf({ az: 359.9, el: 90, dist: 1000 })).toEqual({ az: 71, el: EL_EDGES.length - 2, range: 0 });
    expect(cellOf({ az: 360, el: -5, dist: 9e5 })).toEqual({ az: 0, el: 0, range: 4 });
    expect(EL_EDGES.map((e) => Math.round(elShare(e) * (EL_EDGES.length - 1)))).toEqual(EL_EDGES.map((_, i) => i));
  });
  test('share needs enough known planes, and distance bands can be picked', () => {
    const rows = [[0, 2, 0, 5, FEW, 4], [0, 2, 1, 9, 1, 1]];
    expect(shareOf(sumCells(rows, 0).get('0|2'))).toBe(4 / FEW);
    expect(shareOf(sumCells(rows, 1).get('0|2'))).toBe(null);
    expect(sumCells(rows).get('0|2')).toMatchObject({ heard: 14, known: FEW + 1, both: 5 });
  });
  test('level against distance has the median of each step', () => {
    expect(levelCell({ az: 45, dist: 25000 }, -13)).toEqual({ sector: 1, dist: 2, level: -7 });
    expect([levelCell({ az: 0, dist: 9e6 }, -13), levelCell({ az: 0, dist: 1 }, null)]).toEqual([null, null]);
    expect(levelCell({ az: 0, dist: 1 }, 0).level).toBe(-1);
    const cols = levelColumns([[0, 1, -5, 1], [0, 1, -8, 3], [3, 0, -2, 1]]);
    expect(cols.map((c) => [c.dist, c.n, c.median])).toEqual([[0, 1, -3], [1, 4, -15]]);
    expect(levelColumns([[0, 1, -5, 1], [3, 0, -2, 1]], 3).length).toBe(1);
  });
});

describe('health', () => {
  test('a gap says why: failing, not asked, not running, or before anything was kept', () => {
    const row = (i, polls, fails) => ({ t: T + i * MINUTE, polls, fails });
    const list = steps([row(1, 60, 0), row(2, 60, 60), row(3, 0, 0), row(5, 6, 1)], { from: T, to: T + 6 * MINUTE + 9000, step: MINUTE, since: T + MINUTE });
    expect(list.map((s) => s.state)).toEqual([null, 'ok', 'failed', 'paused', 'off', 'some', null]);
    expect(stretches([...list.slice(0, -1), { state: 'some', t: T + 6 * MINUTE }], MINUTE).at(-1)).toEqual({ state: 'some', from: T + 5 * MINUTE, to: T + 7 * MINUTE });
    expect(spanOf('nope').key).toBe('1h');
  });
  test('now: a pausing source that is silent is resting, a receiver is not', () => {
    const s = (more) => ({ at: T, error: null, intervalMs: 1000, whenIdle: 'poll', ...more });
    expect([nowState(s(), T + 2000), nowState(s(), T + 60000), nowState(s({ whenIdle: 'pause' }), T + 60000), nowState(s({ error: 'x' }), T), nowState(s({ at: 0 }), T)].map((x) => x.key))
      .toEqual(['ok', 'failed', 'paused', 'failed', 'waiting']);
  });
});
