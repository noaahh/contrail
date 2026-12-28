import { expect, test } from 'bun:test';
import { createCamera, dirOf, lensFor, onScreen, project, projectAzEl, radius, unproject, azOf, elOf } from './projection.js';

const close = (a, b, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);
const view = (o) => createCamera({ heading: 0, pitch: 0, fov: 60, width: 1200, height: 800, ...o });

test('the view axis lands in the optical centre', () => {
  for (const k of [0, 0.5, 1]) {
    const cam = view({ heading: 135, pitch: 30, k });
    const p = projectAzEl(cam, 135, 30);
    close(p.x, 600); close(p.y, 400); expect(p.ok).toBe(true);
  }
});

test('the field of view spans the width, also on a tall screen', () => {
  for (const k of [0, 1]) {
    const cam = view({ k });
    close(projectAzEl(cam, 30, 0).x, 1200, 1e-6);
    close(projectAzEl(cam, -30, 0).x, 0, 1e-6);
  }
  const tall = createCamera({ heading: 0, pitch: 0, fov: 60, width: 390, height: 844, k: 0 });
  close(projectAzEl(tall, 30, 0).x, 390, 1e-6);
  // the lens follows the longer side of what is visible: a tall phone gets more stereographic
  expect(createCamera({ heading: 0, pitch: 0, fov: 80, width: 390, height: 844, top: 64, bottom: 244 }).k).toBeGreaterThan(0.4);
  expect(createCamera({ heading: 0, pitch: 0, fov: 80, width: 1280, height: 800 }).k).toBeLessThan(0.15);
});

test('perspective keeps the horizon straight when looking up; stereographic bows it', () => {
  const flat = view({ pitch: 20, k: 0 }), bowed = view({ pitch: 20, k: 1 });
  close(projectAzEl(flat, -25, 0).y, projectAzEl(flat, 0, 0).y, 1e-6);
  expect(projectAzEl(bowed, -25, 0).y).toBeLessThan(projectAzEl(bowed, 0, 0).y - 5);
});

test('east is to the right, up is up', () => {
  const cam = view({ k: 0.5 });
  expect(projectAzEl(cam, 10, 0).x).toBeGreaterThan(600);
  expect(projectAzEl(cam, 0, 10).y).toBeLessThan(400);
});

test('unproject inverts project across the screen, horizon to zenith, every lens', () => {
  for (const k of [0, 0.3, 1]) for (const pitch of [0, 45, 89]) {
    const cam = createCamera({ heading: 220, pitch, fov: k ? 140 : 90, width: 390, height: 844, top: 64, bottom: 244, k });
    for (const [sx, sy] of [[0, 64], [390, 600], [195, 300], [20, 800]]) {
      const d = unproject(cam, sx, sy), p = project(cam, ...d);
      close(Math.hypot(...d), 1, 1e-9); close(p.x, sx, 1e-6); close(p.y, sy, 1e-6);
    }
  }
});

test('the zenith projects when looking straight up, from any heading', () => {
  const cam = view({ heading: 77, pitch: 90, k: 1 });
  const p = projectAzEl(cam, 0, 90);
  close(p.x, 600); close(p.y, 400);
});

test('behind the viewer is not drawable in perspective', () => {
  expect(projectAzEl(view({ k: 0 }), 180, 0).ok).toBe(false);
  expect(projectAzEl(view({ k: 0 }), 89, 0).ok).toBe(true);
});

test('onScreen honours the covered parts of the screen', () => {
  const cam = createCamera({ heading: 0, pitch: 0, fov: 70, width: 390, height: 844, top: 64, bottom: 244, k: 0 });
  expect(onScreen(cam, { ok: true, x: 100, y: 700 })).toBe(false);
  expect(onScreen(cam, { ok: true, x: 100, y: 500 })).toBe(true);
});

test('lens and radius', () => {
  expect(lensFor(60)).toBe(0); expect(lensFor(140)).toBe(1); expect(lensFor(96)).toBeLessThan(0.25);
  close(radius(Math.PI / 4, 0), 1); close(radius(Math.PI / 2, 1), 2);
  const d = dirOf(135, 20);
  close(azOf(d[0], d[1]), 135, 1e-9); close(elOf(...d), 20, 1e-9);
});

test('a rolled camera projects and unprojects the same way', () => {
  const cam = view({ heading: 200, pitch: 35, k: 0.2 }), a = 0.4, c = Math.cos(a), s = Math.sin(a), { r, u } = cam;
  const rolled = { ...cam, r: r.map((v, i) => v * c + u[i] * s), u: u.map((v, i) => u[i] * c - r[i] * s) };
  for (const [x, y] of [[600, 400], [80, 90], [1150, 700]]) {
    const p = project(rolled, ...unproject(rolled, x, y));
    close(p.x, x, 1e-6); close(p.y, y, 1e-6);
  }
});
