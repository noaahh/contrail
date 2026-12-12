import { describe, expect, test } from 'bun:test';
import { share, store } from './store.js';

describe('share', () => {
  test('returns the previous value when nothing changed', () => {
    const prev = { a: [{ hex: 'x', dist: 1 }], b: 'y' };
    expect(share(prev, JSON.parse(JSON.stringify(prev)))).toBe(prev);
  });

  test('keeps unchanged rows and replaces changed ones', () => {
    const prev = [{ hex: 'a', dist: 1 }, { hex: 'b', dist: 2 }];
    const next = share(prev, [{ hex: 'a', dist: 1 }, { hex: 'b', dist: 3 }]);
    expect(next).not.toBe(prev);
    expect(next[0]).toBe(prev[0]);
    expect(next[1]).toEqual({ hex: 'b', dist: 3 });
  });

  test('notices added, removed and reordered entries', () => {
    const prev = [{ hex: 'a' }, { hex: 'b' }];
    expect(share(prev, [{ hex: 'a' }])).toEqual([{ hex: 'a' }]);
    expect(share(prev, [{ hex: 'b' }, { hex: 'a' }])).toEqual([{ hex: 'b' }, { hex: 'a' }]);
    expect(share({ a: 1 }, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined });
    expect(share({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
  });
});

describe('store', () => {
  test('only notifies on real changes and keeps unchanged slices', () => {
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.set({ airports: [{ icao: 'XBEN', landing: [{ id: '14' }] }], passes: [] });
    const airports = store.get().airports, passes = store.get().passes;
    calls = 0;
    store.set({ airports: [{ icao: 'XBEN', landing: [{ id: '14' }] }], passes: [] });
    expect(calls).toBe(0);
    store.set({ passes: [{ hex: 'a' }], airports: [{ icao: 'XBEN', landing: [{ id: '14' }] }] });
    expect(calls).toBe(1);
    expect(store.get().airports).toBe(airports);
    expect(store.get().passes).not.toBe(passes);
    off();
  });
});
