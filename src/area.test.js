import { expect, test } from 'bun:test';
import { areaOf } from './area.js';

test('the address says what is open, and an unknown one opens the sky or the first page', () => {
  expect(['', '#', '#place', '#station', '#station/health', '#station/nope', '#archive'].map((h) => Object.values(areaOf(h)).join(' ').trim()))
    .toEqual(['sky', 'sky', 'sky', 'station compare', 'station health', 'station compare', 'archive']);
});
