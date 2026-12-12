import { expect, test } from 'bun:test';
import { attachLookControls } from './look-controls.js';

function setup(home = true) {
  const canvas = new EventTarget();
  const captured = new Set();
  canvas.ownerDocument = new EventTarget();
  canvas.ownerDocument.defaultView = new EventTarget();
  canvas.setPointerCapture = (id) => captured.add(id);
  canvas.hasPointerCapture = (id) => captured.has(id);
  canvas.releasePointerCapture = (id) => captured.delete(id);
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20 });
  const rotations = [], zooms = [], taps = [];
  let takeovers = 0;
  const controls = attachLookControls(canvas, {
    isHome: () => home,
    takeOver: () => takeovers++,
    rotate: (x, y) => rotations.push([x, y]),
    zoom: (factor) => zooms.push(factor),
    tap: (x, y) => taps.push([x, y]),
  });
  function pointer(type, id, x, y, extra = {}) {
    const e = new Event(type);
    Object.assign(e, { pointerId: id, clientX: x, clientY: y, pointerType: 'touch', button: 0 }, extra);
    canvas.dispatchEvent(e);
  }
  return { canvas, captured, controls, pointer, rotations, zooms, taps, takeovers: () => takeovers };
}

test('a tap or small finger jitter leaves selection and following alone', () => {
  const s = setup();
  s.pointer('pointerdown', 1, 100, 100);
  s.pointer('pointermove', 1, 102, 101);
  s.pointer('pointerup', 1, 102, 101);
  expect(s.rotations).toEqual([]);
  expect(s.takeovers()).toBe(0);
  expect(s.controls.isInteracting()).toBe(false);
  expect(s.captured.size).toBe(0);
  expect(s.taps).toEqual([[92, 81]]); // in canvas coordinates
  s.controls.dispose();
});

test('a drag or a pinch is not a tap', () => {
  const s = setup();
  s.pointer('pointerdown', 1, 100, 100);
  s.pointer('pointermove', 1, 140, 100);
  s.pointer('pointerup', 1, 140, 100);
  s.pointer('pointerdown', 1, 100, 100);
  s.pointer('pointerdown', 2, 200, 100);
  s.pointer('pointerup', 2, 200, 100);
  s.pointer('pointerup', 1, 100, 100);
  expect(s.taps).toEqual([]);
  s.controls.dispose();
});

test('one finger looks around and takes over the camera only once', () => {
  const s = setup();
  s.pointer('pointerdown', 1, 100, 100);
  expect(s.captured.has(1)).toBe(true);
  s.pointer('pointermove', 1, 110, 105);
  s.pointer('pointermove', 1, 120, 95);
  expect(s.rotations).toEqual([[10, 5], [10, -10]]);
  expect(s.takeovers()).toBe(1);
  s.controls.dispose();
});

test('two fingers zoom without rotating, and the remaining finger resumes smoothly', () => {
  const s = setup();
  s.pointer('pointerdown', 1, 100, 100);
  s.pointer('pointerdown', 2, 200, 100);
  s.pointer('pointermove', 2, 250, 100);
  s.pointer('pointermove', 1, 50, 100);
  expect(s.zooms).toEqual([100 / 150, 150 / 200]);
  expect(s.rotations).toEqual([]);
  s.pointer('pointerup', 2, 250, 100);
  s.pointer('pointermove', 1, 60, 105);
  expect(s.rotations).toEqual([[10, 5]]);
  expect(s.takeovers()).toBe(1);
  s.controls.dispose();
});

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  test(`${type} cannot leave a stuck drag`, () => {
    const s = setup();
    s.pointer('pointerdown', 1, 100, 100);
    s.pointer(type, 1, 100, 100);
    s.pointer('pointermove', 1, 200, 200);
    expect(s.rotations).toEqual([]);
    expect(s.controls.isInteracting()).toBe(false);
    s.controls.dispose();
  });
}

for (const type of ['blur', 'visibilitychange', 'dispose']) {
  test(`${type} clears all touches and releases capture`, () => {
    const s = setup();
    s.pointer('pointerdown', 1, 100, 100);
    s.pointer('pointerdown', 2, 200, 100);
    if (type === 'dispose') s.controls.dispose();
    else (type === 'blur' ? s.canvas.ownerDocument.defaultView : s.canvas.ownerDocument).dispatchEvent(new Event(type));
    s.pointer('pointermove', 1, 50, 100);
    expect(s.zooms).toEqual([]);
    expect(s.controls.isInteracting()).toBe(false);
    expect(s.captured.size).toBe(0);
    s.controls.dispose();
  });
}

test('while disabled, gestures do not move the view', () => {
  const s = setup(false);
  s.pointer('pointerdown', 1, 100, 100);
  s.pointer('pointermove', 1, 110, 105);
  s.pointer('pointerdown', 2, 200, 100);
  s.pointer('pointermove', 2, 250, 100);
  expect(s.rotations).toEqual([]);
  expect(s.zooms).toEqual([]);
  expect(s.captured.size).toBe(0);
  expect(s.takeovers()).toBe(1);
  s.controls.dispose();
});

test('right mouse button is not a home-view drag', () => {
  const s = setup();
  s.pointer('pointerdown', 1, 100, 100, { pointerType: 'mouse', button: 2 });
  s.pointer('pointermove', 1, 110, 105);
  expect(s.rotations).toEqual([]);
  expect(s.controls.isInteracting()).toBe(false);
  s.controls.dispose();
});
