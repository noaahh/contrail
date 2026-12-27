import { expect, test } from 'bun:test';
import { dirOf, project, unproject } from '@core/projection.js';
import { bearingWords } from '../passes/status';
import { between, cameraOf, coast, drag, frameOn, nearestTo, offAxis, phoneAxes, phoneCamera, pinch, PITCH_MAX, quatOf, slerp, type Vec3, type View } from './camera';

const frame = { width: 393, height: 852, top: 59, bottom: 190 };
const at = (v: View, d: number[]) => project(cameraOf(v, frame), d[0], d[1], d[2], {}) as { x: number; y: number };
const dir = (v: View, x: number, y: number) => unproject(cameraOf(v, frame), x, y) as Vec3;
const near = (a: number, b: number, tol = 0.01) => expect(Math.abs(a - b)).toBeLessThan(tol);

test('the field spans the height and the horizon sits where the design has it', () => {
  const c = cameraOf({ heading: 0, pitch: 0, fov: 86 }, { ...frame, top: 0, bottom: 0 });
  near((project(c, ...(dirOf(0, 43) as Vec3), {}) as any).y, 0, 0.5);
  const y = at({ heading: 225, pitch: 23, fov: 86 }, dirOf(225, 0)).y;
  expect(y).toBeGreaterThan(530); expect(y).toBeLessThan(600);
});

test('the sky stays under the finger, also across north', () => {
  for (const heading of [225, 359, 1]) {
    let v: View = { heading, pitch: 23, fov: 86 }, x = 200, y = 400;
    const held = dir(v, x, y);
    for (let i = 0; i < 40; i++) { x += 4; y += 1; v = drag(v, frame, x, y, 4, 1); }
    const p = at(v, held);
    near(p.x, x, 0.5); near(p.y, y, 0.5);
    expect(v.heading).toBeGreaterThanOrEqual(0); expect(v.heading).toBeLessThan(360);
  }
});

test('sweeping through the zenith never flips or spins the view', () => {
  let v: View = { heading: 90, pitch: 60, fov: 86 };
  for (let i = 0; i < 120; i++) {
    const next = drag(v, frame, 150, 300 + i, 1, 6);
    const turn = Math.abs(((next.heading - v.heading + 540) % 360) - 180);
    expect(turn).toBeLessThan(6);
    expect(next.pitch).toBeLessThanOrEqual(PITCH_MAX);
    expect(next.pitch).toBeGreaterThanOrEqual(v.pitch - 1);
    v = next;
  }
  expect(v.pitch).toBeGreaterThan(85);
});

test('pinching keeps the star between the fingers and stops at the limits', () => {
  let v: View = { heading: 2, pitch: 30, fov: 86 };
  const star = dir(v, 120, 250);
  for (let i = 0; i < 20; i++) v = pinch(v, frame, 120, 250, 1.03);
  near(at(v, star).x, 120, 0.5); near(at(v, star).y, 250, 0.5);
  for (let i = 0; i < 99; i++) v = pinch(v, frame, 120, 250, 1.1);
  expect(v.fov).toBe(32);
  for (let i = 0; i < 99; i++) v = pinch(v, frame, 120, 250, 0.9);
  expect(v.fov).toBe(105);
});

test('coasting ends', () => {
  near(coast(1000, 100), 1000 * 0.998 ** 100);
  expect(coast(1000, 601)).toBe(0);
  expect(coast(5.2, 100)).toBe(0);
});

test('a target is framed inside the free sky, with the usual tilt when it can be', () => {
  expect(frameOn(225, 25, frame)).toEqual({ heading: 225, pitch: 23, fov: 86 });
  for (const el of [-5, 0, 50, 75, 89]) {
    const p = at(frameOn(-10, el, frame), dirOf(350, el));
    near(p.x, frame.width / 2, 1);
    expect(p.y).toBeGreaterThan(59 + 39); expect(p.y).toBeLessThan(852 - 190 - 39);
  }
});

test('views blend the short way round north', () => {
  near(between({ heading: 350, pitch: 0, fov: 86 }, { heading: 20, pitch: 10, fov: 86 }, 0.5).heading, 5);
});

test('the phone upright, tilted and rolled', () => {
  for (const [heading, pitch] of [[0, 0], [90, 0], [225, 40], [359, -20], [10, 80]]) {
    const { f, r, u } = phoneAxes(quatOf({ heading, pitch })), want = dirOf(heading, pitch);
    for (let i = 0; i < 3; i++) near(f[i], want[i], 1e-6);
    near(r[2], 0, 1e-6); expect(u[2]).toBeGreaterThan(0);
    near(f[0] * r[0] + f[1] * r[1] + f[2] * r[2], 0, 1e-6);
  }
  // Core Motion's reference attitude: flat on its back, its right side to the north. The back looks down.
  const flat = phoneAxes({ x: 0, y: 0, z: 0, w: 1 });
  near(flat.f[2], -1); near(flat.r[1], 1); near(flat.u[0], -1);
  // Upright and level is the same picture as the camera a finger moves.
  const a = phoneCamera(quatOf({ heading: 200, pitch: 15 }), 86, frame), b = cameraOf({ heading: 200, pitch: 15, fov: 86 }, frame);
  const p = project(a, ...(dirOf(210, 30) as Vec3), {}) as any, q = project(b, ...(dirOf(210, 30) as Vec3), {}) as any;
  near(p.x, q.x); near(p.y, q.y); near(a.heading, 200); near(a.pitch, 15);
});

test('attitudes blend through north without going round', () => {
  const m = phoneAxes(slerp(quatOf({ heading: 350, pitch: 0 }), quatOf({ heading: 10, pitch: 0 }), 0.5));
  near(m.f[0], 0, 1e-6); near(m.f[1], 1, 1e-6);
});

test('which way a direction is off the axis', () => {
  const cam = cameraOf({ heading: 0, pitch: 0, fov: 86 }, frame);
  const o = offAxis(cam, dirOf(30, 0) as number[]);
  near(o.error, 30); near(o.right, 30); near(o.up, 0);
  near(offAxis(cam, dirOf(0, 20) as number[]).up, 20);
  near(offAxis(cam, dirOf(180, 0) as number[]).error, 180);
});

test('what an axis points at: the nearest, a tie to the closer aircraft', () => {
  const list = [{ id: 'a', dir: dirOf(10, 20) as number[], dist: 9000 }, { id: 'b', dir: dirOf(10.2, 20) as number[], dist: 4000 }, { id: 'c', dir: dirOf(14, 20) as number[], dist: 100 }];
  expect(nearestTo(dirOf(10, 20) as number[], list, 10)?.id).toBe('b');
  expect(nearestTo(dirOf(14, 20) as number[], list, 10)?.id).toBe('c');
  expect(nearestTo(dirOf(100, 20) as number[], list, 10)).toBeNull();
});

test('a chosen plane, the picture and the words for it point the same way', () => {
  for (let az = 0; az < 360; az += 7) {
    const v = frameOn(az, 14, frame), c = cameraOf(v, frame), p = at(v, dirOf(az, 14));
    near(p.x, frame.width / 2, 1);
    expect(bearingWords((Math.atan2(c.f[0], c.f[1]) * 180) / Math.PI)).toBe(bearingWords(az));
  }
});
