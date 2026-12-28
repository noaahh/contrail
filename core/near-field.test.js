import { expect, test } from 'bun:test';
import { nearField, SHOULDER } from './near-field.js';

test('the same sector always grows the same silhouette, another sector another one', () => {
  expect(nearField(150, 205, 8)).toEqual(nearField(150, 205, 8));
  expect(nearField(150, 205, 8)).not.toEqual(nearField(151, 205, 8));
});

test('the tree line covers the sector, stays near `below` and rounds down at both ends', () => {
  const { trees } = nearField(150, 205, 8);
  expect(trees[0][0]).toBe(150);
  expect(trees.at(-1)[0]).toBeCloseTo(205, 6);
  expect(trees[0][1]).toBeCloseTo(0, 6);
  expect(trees.at(-1)[1]).toBeCloseTo(0, 6);
  for (const [az, el] of trees) {
    expect(el).toBeLessThanOrEqual(8 * 1.08 + 1e-9);
    if (az - 150 > SHOULDER && 205 - az > SHOULDER) expect(el).toBeGreaterThanOrEqual(8 * 0.7 - 1e-9);
  }
});

test('roofs stand inside the sector, clear of its ends, lower than the trees allow', () => {
  const { roofs } = nearField(150, 205, 8);
  expect(roofs.length).toBeGreaterThanOrEqual(1);
  for (const roof of roofs) {
    for (const [az, el] of roof) {
      expect(az).toBeGreaterThan(150 + SHOULDER);
      expect(az).toBeLessThan(205 - SHOULDER);
      expect(el).toBeLessThanOrEqual(8 * 0.8 + 1e-9);
    }
  }
  // houses do not overlap
  for (let i = 1; i < roofs.length; i++) expect(roofs[i][0][0]).toBeGreaterThan(roofs[i - 1].at(-1)[0]);
});

test('a sector through north, and one too narrow for a house', () => {
  const { trees } = nearField(350, 20, 6);
  expect(trees[0][0]).toBe(350);
  expect(trees.at(-1)[0]).toBeCloseTo(380, 6);
  expect(nearField(10, 16, 5).roofs).toEqual([]);
});
