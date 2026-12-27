import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { clock, motion, openingCue, pickTarget, timing } from './outside.js';

const row = (hex, t, more = {}) => ({ hex, name: hex, t, from: 180, nowElev: 20, bearing: 200, elevation: 40, approx: false, turning: false, ...more });
const sel = (hex, more = {}) => ({
  hex, name: hex, track: 90, now: { dist: 9000, bearing: 300, elevation: 12 }, approaching: true, closest: { t: 400, dist: 3000, bearing: 320, elevation: 30 }, ...more,
});

test('without a pin: the first pass not skipped, skipped by identity as the list moves', () => {
  const passes = [row('a', 30), row('b', 90), row('c', 200)];
  assert.equal(pickTarget({}, passes, null).target.hex, 'a');
  assert.equal(pickTarget({}, passes, null).then.hex, 'b');
  const s = { skipped: ['a'] };
  assert.equal(pickTarget(s, passes, null).target.hex, 'b');
  // a new pass arrives first: the skipped one stays skipped
  assert.equal(pickTarget(s, [row('z', 10), ...passes], null).target.hex, 'z');
  assert.equal(pickTarget(s, [row('z', 10), ...passes], null).then.hex, 'b');
  assert.deepEqual(pickTarget({}, [], null), { target: null, then: null, lost: false });
});

test('a pinned plane stays the target wherever it is in the passes', () => {
  const passes = [row('a', 30), row('b', 90), row('c', 200)];
  const r = pickTarget({ pin: 'c' }, passes, null);
  assert.equal(r.target.hex, 'c'); assert.equal(r.target.pinned, true); assert.equal(r.then.hex, 'a');
  // also when it is not a pass at all: from the selected snapshot
  const only = pickTarget({ pin: 'x' }, passes, sel('x')).target;
  assert.deepEqual([only.hex, only.from, only.nowElev, only.t, only.elevation, only.leaving, only.approx], ['x', 300, 12, 400, 30, false, true]);
  // in both: the row's timing, the snapshot's track
  const both = pickTarget({ pin: 'b' }, passes, sel('b')).target;
  assert.deepEqual([both.t, both.from, both.track], [90, 180, 90]);
});

test('a pinned plane after its pass, and when it goes quiet', () => {
  assert.equal(pickTarget({ pin: 'a' }, [row('a', -10)], null).target.leaving, true);
  const gone = pickTarget({ pin: 'x' }, [], sel('x', { approaching: false, closest: null }));
  assert.equal(gone.target.leaving, true); assert.equal(gone.target.t, null);
  const lost = pickTarget({ pin: 'x' }, [row('a', 30)], null);
  assert.deepEqual([lost.target, lost.then.hex, lost.lost], [null, 'a', true]);
  // it shows up again: the pin holds
  assert.equal(pickTarget({ pin: 'x' }, [row('a', 30), row('x', 60)], null).target.hex, 'x');
  // its window over: leaving too
  assert.equal(pickTarget({ pin: 'a' }, [row('a', 20, { window: { start: -60, end: -1 } })], null).target.leaving, true);
});

test('horizontal motion, only when reliable', () => {
  assert.equal(motion({ from: 0, nowElev: 20, track: 90 }), 'right'); // north of you, flying east
  assert.equal(motion({ from: 0, nowElev: 20, track: 270 }), 'left');
  assert.equal(motion({ from: 0, nowElev: 20, track: 185 }), 'towards');
  assert.equal(motion({ from: 0, nowElev: 20, track: 5 }), 'away');
  assert.equal(motion({ from: 180, nowElev: 20, bearing: 200, t: 60 }), 'right'); // from the closest approach
  assert.equal(motion({ from: 180, nowElev: 20, bearing: 160, t: 60 }), 'left');
  assert.equal(motion({ from: 180, nowElev: 20, bearing: 160, t: -25 }), 'right'); // past it: closest is behind
  assert.equal(motion({ from: 180, nowElev: 20, bearing: 181, t: 60 }), 'towards');
  assert.equal(motion({ from: 180, nowElev: 20, bearing: 200, t: 10 }), null); // at its closest, no track
  assert.equal(motion({ from: 0, nowElev: 20, track: 90, turning: true }), null);
  assert.equal(motion({ from: 0, nowElev: 80, track: 90 }), null);
});

test('where a pass will come into sight', () => {
  const w = { start: 221, startBearing: 225, startElevation: 35, best: 300, bearing: 90, elevation: 80 };
  assert.equal(openingCue(w), 'In 3:41, look south west, about halfway up the sky.');
  assert.equal(openingCue({ ...w, start: 480 }), 'In about 8 min, look south west, about halfway up the sky.');
  assert.equal(openingCue({ ...w, startElevation: 72 }), 'In 3:41, look almost straight overhead.');
  assert.deepEqual([openingCue({ ...w, start: 0 }), openingCue(undefined)], [null, null]);
});

test('clock and timing', () => {
  assert.deepEqual([clock(3), clock(29), clock(98), clock(700), clock(50, true), clock(400, true)], ['now', '0:29', '1:38', 'about 12 min', 'about a minute', 'about 7 min']);
  assert.deepEqual(timing({ t: 98 }), { label: 'Closest to you in', value: '1:38', note: null });
  assert.deepEqual(timing({ t: 2 }), { label: 'Closest to you', value: 'now', note: null });
  assert.equal(timing({ t: 400, turning: true }).value, 'about 7 min');
  assert.equal(timing({ t: 400, turning: true }).note, 'It is turning, so the time may shift.');
  assert.equal(timing({ t: null }), null);
  assert.equal(timing({ t: -10, leaving: true }).value, null);
  assert.deepEqual(timing({ t: 120, window: { start: 40, end: 200, best: 120 } }), { label: 'In sight in', value: '0:40', note: null });
  assert.deepEqual(timing({ t: 120, window: { start: -5, end: 200, best: 70 } }), { label: 'Best view in', value: '1:10', note: null });
  assert.deepEqual(timing({ t: 0, window: { start: -50, end: 100, best: -2 } }), { label: 'Best view', value: 'now', note: null });
  assert.deepEqual(timing({ t: -20, window: { start: -80, end: 45, best: -20 } }), { label: 'Out of sight in', value: '0:45', note: null });
  assert.equal(timing({ t: -20, window: { start: -80, end: 0 } }).label, 'Out of sight now');
});
