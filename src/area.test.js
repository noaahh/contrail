import { expect, test } from 'bun:test';
import { areaOf } from './area.js';

test('the address says what is open, and an unknown one opens the sky or the first page', () => {
  expect(['', '#', '#place', '#station', '#station/signal', '#station/nope', '#archive'].map((h) => Object.values(areaOf(h)).join(' ').trim()))
    .toEqual(['sky', 'sky', 'sky', 'station health', 'station signal', 'station health', 'archive']);
});
