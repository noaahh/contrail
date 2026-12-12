import { describe, expect, test } from 'bun:test';
import { MAX_FIXES, addFix, createTrail } from './trail.js';

// A flight in a local metric frame: x east, y north, 200 m/s, one fix every 2 s.
const fixAt = (i, { track = 90, vs = 0, known = true, turnAt = Infinity } = {}) => {
  const t = i * 2000;
  if (i <= turnAt) return { fix: { t, track, vs, known }, at: { x: i * 400, y: 0, z: 10000 + vs * i * 2 } };
  const j = i - turnAt; // then due north
  return { fix: { t, track: 0, vs, known }, at: { x: turnAt * 400, y: j * 400, z: 10000 + vs * i * 2 } };
};

describe('trail', () => {
  test('a straight flight is two vertices spanning the last MAX_FIXES fixes', () => {
    const trail = createTrail();
    for (let i = 0; i < 150; i++) { const { fix, at } = fixAt(i); addFix(trail, fix, at); }
    expect(trail.points).toHaveLength(2);
    // the original trail started at the 100th-last fix: i = 50
    expect(trail.points[0].x).toBeCloseTo(50 * 400, 6);
    expect(trail.points[1].x).toBe(149 * 400);
    expect(trail.times[0]).toBe(50 * 2000);
  });

  test('a turn keeps its corner', () => {
    const trail = createTrail();
    for (let i = 0; i < 40; i++) { const { fix, at } = fixAt(i, { turnAt: 20 }); addFix(trail, fix, at); }
    expect(trail.points).toHaveLength(3);
    expect(trail.points[1]).toEqual({ x: 20 * 400, y: 0, z: 10000 });
    expect(trail.points[2]).toEqual({ x: 20 * 400, y: 19 * 400, z: 10000 });
  });

  test('the corner drops off once it is older than the window', () => {
    const trail = createTrail();
    for (let i = 0; i < 20 + MAX_FIXES + 5; i++) { const { fix, at } = fixAt(i, { turnAt: 20 }); addFix(trail, fix, at); }
    expect(trail.points).toHaveLength(2);
    expect(trail.points[0].x).toBe(20 * 400);
    expect(trail.points[0].y).toBeCloseTo(5 * 400, 6);
  });

  test('climbing at a steady rate is still straight; a level-off is a corner', () => {
    const trail = createTrail();
    for (let i = 0; i < 30; i++) { const { fix, at } = fixAt(i, { vs: 10 }); addFix(trail, fix, at); }
    expect(trail.points).toHaveLength(2);
    addFix(trail, { t: 30 * 2000, track: 90, vs: 0, known: true }, { x: 30 * 400, y: 0, z: 10000 + 10 * 29 * 2 });
    expect(trail.points).toHaveLength(3);
  });

  test('without a known track every fix is a vertex, at most MAX_FIXES', () => {
    const trail = createTrail();
    for (let i = 0; i < 130; i++) { const { fix, at } = fixAt(i, { known: false }); addFix(trail, fix, at); }
    expect(trail.points).toHaveLength(MAX_FIXES);
    expect(trail.points[0].x).toBe(30 * 400);
  });

  test('a position that jumps off the line is kept', () => {
    const trail = createTrail();
    for (let i = 0; i < 10; i++) { const { fix, at } = fixAt(i); addFix(trail, fix, at); }
    expect(addFix(trail, { t: 10 * 2000, track: 90, vs: 0, known: true }, { x: 10 * 400, y: 300, z: 10000 })).toBe(true);
    expect(trail.points).toHaveLength(3);
  });

  test('reports when the vertex count changed', () => {
    const trail = createTrail();
    expect(addFix(trail, ...Object.values(fixAt(0)))).toBe(true);
    expect(addFix(trail, ...Object.values(fixAt(1)))).toBe(true);
    expect(addFix(trail, ...Object.values(fixAt(2)))).toBe(false);
  });
});
