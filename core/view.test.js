import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { discPoint, discWedge, edgePointer, framePitch, homeHorizonRow, offDefault, pitchForHorizon, pointerWords } from './view.js';
import { createCamera, dirOf, project } from './projection.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const CAM = createCamera({ heading: 0, pitch: 10, fov: 70, width: 1600, height: 1000, k: 0 });

test('edge pointers: none in view, sides by the shorter turn, top and bottom when ahead', () => {
  assert.equal(edgePointer(CAM, 5, 15), null);
  assert.deepEqual(edgePointer(CAM, 110, 20), { side: 'right', turn: 110, look: 10 });
  assert.deepEqual(edgePointer(CAM, 250, 20), { side: 'left', turn: -110, look: 10 });
  assert.deepEqual(edgePointer(CAM, 179, 5), { side: 'right', turn: 179, look: -5 });
  assert.deepEqual(edgePointer(CAM, 2, 70), { side: 'top', turn: 2, look: 60 });
  assert.deepEqual(edgePointer(createCamera({ heading: 0, pitch: 60, fov: 70, width: 1600, height: 1000, k: 0 }), 2, 5), { side: 'bottom', turn: 2, look: -55 });
  // just inside the edge counts as out of view, so a pointer never sits on top of the plane
  assert.notEqual(edgePointer(CAM, 34, 10), null);
  // the part of the screen under a phone's sheet is not in view
  const phone = createCamera({ heading: 0, pitch: 10, fov: 80, width: 390, height: 844, top: 64, bottom: 244, k: 0 });
  assert.equal(edgePointer(phone, 0, -45)?.side, 'bottom');
  assert.equal(edgePointer(phone, 0, -25), null);
  assert.equal(pointerWords({ side: 'right', turn: 110, look: 0 }), '110° right');
  assert.equal(pointerWords({ side: 'left', turn: -40, look: 0 }), '40° left');
  assert.equal(pointerWords({ side: 'top', turn: 2, look: 60 }), 'look up 60°');
});

test('radar disc projection', () => {
  const r = 50, range = 40000;
  assert.deepEqual(discPoint(0, 0, range, r), { x: 50, y: 50 });
  const n = discPoint(0, 20000, range, r);
  near(n.x, 50); near(n.y, 25);
  const e = discPoint(90, 40000, range, r);
  near(e.x, 100); near(e.y, 50);
  assert.equal(discPoint(90, 40001, range, r), null);
  const [a, b] = discWedge(0, 60);
  near(a, -Math.PI / 2 - Math.PI / 6); near(b, -Math.PI / 2 + Math.PI / 6);
});

test('off the default view', () => {
  const home = { pitch: 10, fov: 60 };
  assert.equal(offDefault({ pitch: 20, fov: 60 }, home), false);
  assert.equal(offDefault({ pitch: 60, fov: 60 }, home), true);
  assert.equal(offDefault({ pitch: 10, fov: 30 }, home), true);
});

test('the default view keeps the horizon low: lower fifth on a desktop, above the disc on a phone', () => {
  assert.equal(homeHorizonRow({ height: 800, top: 0, rest: 24 }), 640);
  assert.equal(homeHorizonRow({ height: 844, top: 64, rest: 244, disc: { y: 502 }, phone: true }), 488);
  assert.equal(homeHorizonRow({ height: 844, top: 64, rest: 244, phone: true }), 490); // before the disc is placed
  // a disc that sits high (odd layout) does not push the horizon past half the visible sky
  assert.equal(homeHorizonRow({ height: 844, top: 64, rest: 244, disc: { y: 200 }, phone: true }), 490);
  for (const [view, y] of [
    [{ fov: 96, width: 1280, height: 800, top: 0, bottom: 24 }, 640],
    [{ fov: 76, width: 390, height: 844, top: 64, bottom: 244 }, 488],
    [{ fov: 96, width: 1920, height: 1080, top: 0, bottom: 24 }, 864],
  ]) {
    const pitch = pitchForHorizon(view, y);
    near(project(createCamera({ ...view, heading: 123, pitch }), ...dirOf(123, 0)).y, y, 0.5);
    assert.ok(pitch > 15 && pitch < 40, String(pitch));
  }
});

test('framing a plane: centred when high, the default pitch when low, but never under the sheet', () => {
  const desk = createCamera({ heading: 0, pitch: 22, fov: 96, width: 1280, height: 800, top: 0, bottom: 24 });
  assert.equal(framePitch(50, 22, desk), 50);
  assert.equal(framePitch(10, 22, desk), 22);
  // on the horizon: lifted to just above the bottom fifth, a little under the default
  const low = framePitch(-1, 22, desk);
  assert.ok(low > 18 && low < 22, String(low));
  // a phone with the sheet raised: little room under the centre, so a low plane is lifted less
  const raised = createCamera({ heading: 0, pitch: 31, fov: 76, width: 390, height: 844, top: 64, bottom: 540 });
  const pitch = framePitch(5, 31, raised);
  assert.ok(pitch > 5 && pitch < 31, String(pitch));
  const p = project(createCamera({ ...raised, pitch }), ...dirOf(0, 5));
  assert.ok(p.y < 844 - 540 - 30, String(p.y));
});
