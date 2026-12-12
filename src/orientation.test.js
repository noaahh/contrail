import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { fromEvent, guide } from './orientation.js';

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('phone upright facing north looks at the horizon, north', () => {
  const o = fromEvent({ alpha: 0, beta: 90, gamma: 0 });
  near(o.heading, 0); near(o.pitch, 0);
});

test('turning the phone: alpha counts anticlockwise, iOS compass heading clockwise', () => {
  near(fromEvent({ alpha: 90, beta: 90, gamma: 0 }).heading, 270);
  near(fromEvent({ webkitCompassHeading: 90, alpha: 0, beta: 90, gamma: 0 }).heading, 90);
});

test('tilting the top away points the back of the phone up', () => {
  const o = fromEvent({ alpha: 0, beta: 135, gamma: 0 });
  near(o.pitch, 45); near(o.heading, 0);
  assert.equal(fromEvent({ alpha: null, beta: 1, gamma: 1 }), null);
});

test('outside guide, with and without a compass', () => {
  assert.deepEqual(guide({ heading: 90, pitch: 10 }, 130, 70), {
    turn: { label: 'Turn', value: '40° right', deg: 40 }, look: { label: 'Look up', value: '60°', deg: 60 }, found: false,
  });
  const there = guide({ heading: 128, pitch: 66 }, 130, 70);
  assert.equal(there.found, true);
  assert.equal(there.turn.value, 'Ahead');
  assert.equal(there.look.value, 'Right there');
  assert.equal(guide({ heading: 350, pitch: 40 }, 10, 20).turn.value, '20° right');
  assert.equal(guide({ heading: 350, pitch: 40 }, 10, 20).look.label, 'Look down');
  assert.deepEqual(guide(null, 135, 60), {
    turn: { label: 'Look', value: 'South east', detail: '135° from north' },
    look: { label: 'Up', value: '60°', detail: 'high in the sky' }, found: false,
  });
});
