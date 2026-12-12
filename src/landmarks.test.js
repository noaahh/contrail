import { expect, test } from 'bun:test';
import { landmarkCue } from './landmarks.js';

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
