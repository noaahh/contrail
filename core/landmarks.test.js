import { expect, test } from 'bun:test';
import { landmarkCue, withLandmark } from './landmarks.js';

const marks = [{ name: 'the mast', bearing: 358 }, { name: 'the ridge', bearing: 18 }];
test('a skyline cue follows the nearest mark across north', () => {
  expect(landmarkCue(marks, 1, 25)).toBe('In line with the mast');
  expect(landmarkCue(marks, 4, 25)).toBe('Right of the mast');
  expect(landmarkCue(marks, 12, 25)).toBe('Left of the ridge');
});
test('omit cues away from a landmark or near the zenith', () => {
  expect(landmarkCue(marks, 52, 18)).toBeNull();
  expect(landmarkCue(marks, 18, 83)).toBeNull();
  expect(landmarkCue(marks, 18, -1)).toBeNull();
  expect(landmarkCue(null, 18, 30)).toBeNull();
});
test('a new landmark replaces one with its name or at its bearing, in the order of the skyline', () => {
  expect(withLandmark(marks, ' the tower ', 90).map((p) => p.name)).toEqual(['the ridge', 'the tower', 'the mast']);
  expect(withLandmark(marks, 'The Mast', 5)).toEqual([{ name: 'The Mast', bearing: 5 }, { name: 'the ridge', bearing: 18 }]);
  expect(withLandmark(marks, 'the oak', 18).map((p) => p.name)).toEqual(['the oak', 'the mast']);
});
