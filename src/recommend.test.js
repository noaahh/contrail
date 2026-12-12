import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { recommend, rowsAfter } from './recommend.js';

const STATS = { totals: { passes: 120 }, types: [{ type: 'A320', n: 60 }, { type: 'B789', n: 25 }, { type: 'A388', n: 1 }] };
const pass = (hex, t, more = {}) => ({
  hex, t, type: 'A320', elevation: 40, approx: false, sunlit: false,
  window: { start: Math.max(0, t - 40), end: t + 40, best: t, elevation: more.elevation ?? 40, bearing: 180 }, ...more,
});

test('no reason, no recommendation', () => {
  assert.equal(recommend([]), null);
  assert.equal(recommend([pass('a', 60), pass('b', 200)], { stats: STATS }), null);
});

test('a rare visitor a few minutes out beats an ordinary overhead pass now', () => {
  const r = recommend([pass('a', 60, { elevation: 80 }), pass('b', 500, { type: 'A388' })], { stats: STATS });
  assert.equal(r.hex, 'b');
  assert.equal(r.reason, 'A rare visitor here');
});

test('a type missing from your log counts once the log has a few', () => {
  const log = [{ hex: 'x', type: 'A320' }, { hex: 'y', type: 'B789' }, { hex: 'z', type: 'BCS3' }];
  const r = recommend([pass('a', 60), pass('b', 300, { type: 'PC24' })], { log });
  assert.deepEqual([r.hex, r.key], ['b', 'new']);
  assert.equal(recommend([pass('b', 300, { type: 'PC24' })], { log: log.slice(0, 1) }), null, 'everything is new to a one-plane log');
  assert.equal(recommend([pass('x', 300, { type: 'PC24' })], { log: [...log, { hex: 'w', type: 'PC24' }] }).key, 'again');
});

test('sunlight, overhead and a long window are reasons, plain visibility is not', () => {
  assert.equal(recommend([pass('a', 60, { sunlit: true })]).reason, 'Still in sunlight up there');
  assert.equal(recommend([pass('a', 60, { elevation: 80 })]).key, 'overhead');
  const long = pass('a', 200, { window: { start: 0, end: 300, best: 200, elevation: 40, bearing: 0 } });
  assert.equal(recommend([long]).reason, 'In sight for 5 minutes');
});

test('the pick and its reason hold until another is clearly better', () => {
  const a = pass('a', 60, { sunlit: true, elevation: 80 }), b = pass('b', 50, { sunlit: true, elevation: 82 });
  const first = recommend([a, b]);
  assert.equal(first.hex, 'b');
  const prev = { hex: 'a', key: 'overhead' };
  const held = recommend([a, b], { prev });
  assert.deepEqual([held.hex, held.reason], ['a', 'Almost straight overhead'], 'b is only a little better: a stays, with its reason');
  assert.equal(recommend([a, pass('c', 70, { type: 'A388' })], { stats: STATS, prev }).hex, 'c', 'a rare one takes over');
  assert.equal(recommend([b], { prev }).hex, 'b', 'a pick that is gone is replaced');
});

test('the recommended pass takes the last row when it is further down', () => {
  const ps = ['n', 'a', 'b', 'c', 'd'].map((hex) => ({ hex }));
  assert.deepEqual(rowsAfter(ps, 3, null), ['a', 'b', 'c']);
  assert.deepEqual(rowsAfter(ps, 3, 'b'), ['a', 'b', 'c']);
  assert.deepEqual(rowsAfter(ps, 3, 'd'), ['a', 'b', 'd']);
  assert.deepEqual(rowsAfter(ps, 1, 'd'), ['d']);
  assert.deepEqual(rowsAfter(ps, 0, 'd'), ['d']);
  assert.deepEqual(rowsAfter(ps, 0, 'n'), [], 'the next pass is the card itself');
  assert.deepEqual(rowsAfter(ps, 1, 'gone'), ['a']);
});
