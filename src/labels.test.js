import { describe, expect, test } from 'bun:test';
import { DOT_M, FAR_M, placeLabel, strongSet, wantsDot, wantsLabel, wantsLines } from './labels.js';

describe('strongSet', () => {
  test('is the next three passes and the selected or watched plane', () => {
    const passes = ['a', 'b', 'c', 'd'].map((hex) => ({ hex }));
    expect([...strongSet(passes, 'x')].sort()).toEqual(['a', 'b', 'c', 'x']);
    expect([...strongSet(passes, 'x', 'd')].sort()).toEqual(['a', 'b', 'c', 'd', 'x']);
    expect([...strongSet(passes.slice(0, 1))]).toEqual(['a']);
    expect(strongSet([], undefined).size).toBe(0);
  });
});

describe('wantsLabel', () => {
  test('strong planes are always labelled', () => {
    expect(wantsLabel({ strong: true, phone: true, distance: 1e6 })).toBe(true);
  });

  test('phones label strong planes only', () => {
    expect(wantsLabel({ strong: false, phone: true, distance: 1000 })).toBe(false);
  });

  test('desktop labels drop beyond the fade-out distance, with some slack before removal', () => {
    expect(wantsLabel({ strong: false, phone: false, distance: FAR_M - 1 })).toBe(true);
    expect(wantsLabel({ strong: false, phone: false, distance: FAR_M + 1 })).toBe(false);
    expect(wantsLabel({ strong: false, phone: false, distance: FAR_M + 1, had: true })).toBe(true);
    expect(wantsLabel({ strong: false, phone: false, distance: FAR_M * 1.2, had: true })).toBe(false);
  });
});

test('lines only for strong planes, so the sky stays uncluttered', () => {
  expect(wantsLines({ strong: false })).toBe(false);
  expect(wantsLines({ strong: true })).toBe(true);
});

test('far planes are dots, with slack around the switch', () => {
  expect(wantsDot({ distance: DOT_M + 1, dot: false })).toBe(true);
  expect(wantsDot({ distance: DOT_M - 1, dot: false })).toBe(false);
  expect(wantsDot({ distance: DOT_M - 1, dot: true })).toBe(true);
  expect(wantsDot({ distance: DOT_M / 1.2, dot: true })).toBe(false);
});

describe('placeLabel', () => {
  const bounds = { x0: 0, y0: 0, x1: 1280, y1: 776 };
  const size = { w: 100, h: 26 };
  test('under the plane when that is free', () => {
    expect(placeLabel({ x: 600, y: 300, r: 10 }, size, [], bounds)).toEqual({ side: 'below', x: 550, y: 316, w: 100, h: 26 });
  });
  test('moves to another side to keep clear of a card, and is left out when boxed in', () => {
    const card = { x: 24, y: 24, w: 340, h: 267 }; // "Next over you"
    const p = placeLabel({ x: 380, y: 250, r: 10 }, size, [card], bounds);
    expect(p.side).toBe('right');
    const b = p;
    expect(b.x < card.x + card.w + 4 && b.x + b.w + 4 > card.x && b.y < card.y + card.h + 4 && b.y + b.h + 4 > card.y).toBe(false);
    const around = [card, { x: 250, y: 290, w: 200, h: 100 }, { x: 0, y: 240, w: 600, h: 20 }];
    expect(placeLabel({ x: 300, y: 280, r: 10 }, size, around, bounds)).toBeNull();
  });
  test('labels do not overlap each other, and stay inside the visible sky', () => {
    const first = placeLabel({ x: 600, y: 300, r: 10 }, size, [], bounds);
    const second = placeLabel({ x: 610, y: 305, r: 10 }, size, [first], bounds);
    expect(second.side).not.toBe('below');
    expect(placeLabel({ x: 640, y: 770, r: 10 }, size, [], bounds).side).toBe('above');
    expect(placeLabel({ x: 5, y: 300, r: 10 }, { w: 300, h: 26 }, [], bounds).side).toBe('right');
  });
  test('keeps the side it had when that is still free', () => {
    expect(placeLabel({ x: 600, y: 300, r: 10 }, size, [], bounds, 'left').side).toBe('left');
    expect(placeLabel({ x: 600, y: 300, r: 10 }, size, [], bounds, 'nonsense').side).toBe('below');
  });
});
