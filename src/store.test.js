import { describe, expect, test } from 'bun:test';
import { parseSettings, share, store } from './store.js';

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

describe('parseSettings', () => {
  test('keeps valid 0.1.0 settings and fills in newer defaults', () => {
    const s = parseSettings(JSON.stringify({ minElev: 20, ambient: false, lowPower: true, orient: true, headingOffset: -12, buzz: true }));
    expect(s).toEqual({
      landmarks: [], minElev: 20, ambient: false, lowPower: true, orient: true, headingOffset: -12, buzz: true, place: null, eyeHeightM: null, strip: true,
    });
  });

  test('keeps valid place, eye height and landmarks and drops malformed fields', () => {
    const good = parseSettings(JSON.stringify({
      place: { kind: 'device', lat: 47.4, lon: 8.5, accuracy: 18, at: 1000 },
      eyeHeightM: 13.5,
      landmarks: [{ name: 'Uetliberg', bearing: 245 }, { name: '', bearing: 10 }, { name: 'Bad', bearing: 'north' }],
    }));
    expect(good.place).toEqual({ kind: 'device', lat: 47.4, lon: 8.5, accuracy: 18, at: 1000 });
    expect(good.eyeHeightM).toBe(13.5);
    expect(good.landmarks).toEqual([{ name: 'Uetliberg', bearing: 245 }]);

    const bad = parseSettings(JSON.stringify({
      place: { kind: 'picked' }, eyeHeightM: '11', landmarks: null, minElev: 999, ambient: 'yes',
    }));
    expect(bad.place).toBeNull();
    expect(bad.eyeHeightM).toBeNull();
    expect(bad.landmarks).toEqual([]);
    expect(bad.minElev).toBe(10);
    expect(bad.ambient).toBe(true);

    for (const raw of [null, '', '{bad', '"string"', '[]', '42']) {
      expect(parseSettings(raw)).toEqual({
        landmarks: [], minElev: 10, ambient: true, lowPower: false, orient: false, headingOffset: 0, buzz: false, place: null, eyeHeightM: null, strip: true,
      });
    }
  });
});
