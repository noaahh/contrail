import { describe, expect, test } from 'bun:test';
import { IDLE, angularSpeed, renderInterval } from './cadence.js';

describe('renderInterval', () => {
  test('hidden pages and a covered globe draw nothing by themselves', () => {
    expect(renderInterval({ hidden: true, busy: true })).toBe(Infinity);
    expect(renderInterval({ covered: true, pxPerS: 500 })).toBe(Infinity);
  });

  test('interaction, flying and following draw every tick, even under the sheet', () => {
    expect(renderInterval({ busy: true })).toBe(0);
    expect(renderInterval({ busy: true, covered: true })).toBe(0);
  });

  test('idle pace follows the fastest aircraft on screen, within bounds', () => {
    expect(renderInterval({ pxPerS: 0 })).toBeCloseTo(1 / IDLE.minFps);
    expect(renderInterval({ pxPerS: 15 })).toBeCloseTo(IDLE.pxPerFrame / 15); // 10 fps
    expect(renderInterval({ pxPerS: 10000 })).toBeCloseTo(1 / IDLE.maxFps);
  });

  test('a close overhead pass gets close to full rate, a distant airliner a few frames a second', () => {
    // 1280 px across a 60° view: ~1222 px per radian
    const pxPerRad = 640 / Math.tan(Math.PI / 6);
    const overhead = angularSpeed(0, 0, 1000, 70, 0, 0) * pxPerRad; // 1 km up, 70 m/s
    const distant = angularSpeed(40000, 0, 10000, 0, 230, 0) * pxPerRad; // 41 km out, crossing
    expect(1 / renderInterval({ pxPerS: overhead })).toBeGreaterThan(45);
    expect(1 / renderInterval({ pxPerS: distant })).toBeLessThan(6);
  });
});

describe('angularSpeed', () => {
  test('is speed across the line of sight over distance', () => {
    expect(angularSpeed(1000, 0, 0, 0, 100, 0)).toBeCloseTo(0.1);
    expect(angularSpeed(1000, 0, 0, 100, 0, 0)).toBeCloseTo(0); // straight at you
    expect(angularSpeed(0, 0, 0, 1, 1, 1)).toBe(0);
  });
});
