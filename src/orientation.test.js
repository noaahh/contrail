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

test('a heading is trusted only when it is a real compass heading', () => {
  assert.equal(fromEvent({ alpha: 0, beta: 90, gamma: 0 }).trusted, true);
  assert.equal(fromEvent({ alpha: 0, beta: 90, gamma: 0, absolute: false }).trusted, false);
  assert.equal(fromEvent({ webkitCompassHeading: 90, webkitCompassAccuracy: 10, alpha: 0, beta: 90, gamma: 0, absolute: false }).trusted, true);
  assert.equal(fromEvent({ webkitCompassHeading: 90, webkitCompassAccuracy: -1, alpha: 0, beta: 90, gamma: 0 }).trusted, false);
  assert.equal(fromEvent({ webkitCompassHeading: 90, webkitCompassAccuracy: 40, alpha: 0, beta: 90, gamma: 0 }).trusted, false);
});

test('outside guide: one step at a time with a compass', () => {
  const g = guide({ heading: 90, pitch: 10 }, 132, 70);
  assert.equal(g.step, 'turn'); assert.equal(g.action, 'Turn right'); assert.equal(g.amount, '40°'); assert.equal(g.then, 'then look up 60°');
  near(g.turn, 42); near(g.look, 60);
  const look = guide({ heading: 128, pitch: 10 }, 130, 70);
  assert.deepEqual([look.step, look.action, look.amount], ['look', 'Look up', '60°']);
  const there = guide({ heading: 128, pitch: 66 }, 130, 70);
  assert.deepEqual([there.step, there.action, there.found], ['there', 'Right there', true]);
  assert.equal(guide({ heading: 350, pitch: 40 }, 10, 20).action, 'Turn right');
  assert.equal(guide({ heading: 350, pitch: 40 }, 10, 20).then, 'then look down 20°');
  assert.equal(guide({ heading: 10, pitch: 20 }, 340, 22).then, 'it is at this height');
  assert.deepEqual([guide({ heading: 0, pitch: 20 }, 170, 20).action, guide({ heading: 0, pitch: 20 }, 170, 20).amount], ['Turn around', null]);
});

test('outside guide without a compass: a direction and a height', () => {
  const g = guide(null, 135, 60);
  assert.deepEqual([g.step, g.action, g.then, g.detail, g.found], ['face', 'Face south east', 'then look high in the sky', '135° from north, 60° up', false]);
});
