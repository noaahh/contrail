import { describe, expect, test } from 'bun:test';
import { sameEncounter } from '@core/sightings.js';
import { createLogbook, type Sighting } from './logbook';

const T = 1.78e12;
const flight = { hex: 'abc123', callsign: 'IBE631', registration: 'EC-XXX', type: 'A319', origin: 'MAD', destination: 'ZRH' };

// A server that keeps sightings the way server/store.js does: PUT is idempotent, one mark per encounter.
function setup() {
  const kept: Sighting[] = [], calls: string[] = [];
  let offline = false, dropReply = false, t = T, n = 0, saved: string | null = null, full = false;
  const api = {
    list: async () => { if (offline) throw new Error('offline'); return [...kept]; },
    put: async (e: Sighting) => {
      if (offline) throw new Error('offline');
      calls.push(`put ${e.id}`);
      let had = kept.find((x) => x.id === e.id || sameEncounter(x, e));
      if (!had) kept.push(had = e);
      if (dropReply) { dropReply = false; throw new Error('timeout'); }
      return had;
    },
    remove: async (id: string) => {
      if (offline) throw new Error('offline');
      calls.push(`delete ${id}`);
      const i = kept.findIndex((x) => x.id === id);
      if (i >= 0) kept.splice(i, 1);
    },
    removePlace: async (id: string) => {
      if (offline) throw new Error('offline');
      calls.push(`unplace ${id}`);
      const e = kept.find((x) => x.id === id);
      if (!e) throw Object.assign(new Error('unknown'), { status: 404 });
      delete e.place;
    },
  };
  const store = { load: () => saved, save: (s: string) => { if (full) throw new Error('disk full'); saved = s; } };
  const create = () => createLogbook({ api, store, newId: () => `id${++n}`, now: () => t });
  return {
    kept, calls, create, book: create(),
    set: (o: { offline?: boolean; dropReply?: boolean; full?: boolean; t?: number }) => { offline = o.offline ?? offline; dropReply = o.dropReply ?? dropReply; full = o.full ?? full; t = o.t ?? t; },
  };
}

describe('marking', () => {
  test('stored before it is sent, with one id and the time of the tap', async () => {
    const { book, set, kept, create } = setup();
    set({ offline: true });
    const id = book.mark(flight)!;
    expect(book.get().log.map((e) => [e.id, e.at])).toEqual([[id, T]]);
    expect(book.get().waiting.has(id)).toBe(true);
    await book.send();
    book.close();
    // The app is closed and opened again an hour later, now with a connection.
    set({ offline: false, t: T + 3600000 });
    const again = create();
    expect(again.get().log.map((e) => e.id)).toEqual([id]);
    await again.send();
    expect(kept.map((e) => [e.id, e.at])).toEqual([[id, T]]);
    expect(again.get()).toMatchObject({ pending: 0 });
    expect(again.get().log).toHaveLength(1);
  });
  test('a lost acknowledgement: the retry carries the same id and one sighting survives', async () => {
    const { book, set, kept, calls } = setup();
    set({ dropReply: true });
    const id = book.mark(flight);
    await book.send();
    expect(book.get().pending).toBe(1);
    await book.send();
    expect(calls).toEqual([`put ${id}`, `put ${id}`]);
    expect([kept.length, book.get().pending, book.get().log.length]).toEqual([1, 0, 1]);
    book.close();
  });
  test('storage failure: no success is claimed and nothing is kept', () => {
    const { book, set } = setup();
    set({ full: true });
    expect(book.mark(flight)).toBeNull();
    expect(book.get().log).toEqual([]);
  });
  test('already spotted: the same encounter, not a later flight', async () => {
    const { book, set } = setup();
    book.mark(flight);
    await book.send();
    expect(book.spotted(flight)).not.toBeNull();
    expect(book.spotted({ ...flight, callsign: 'IBE632' })).toBeNull();
    set({ t: T + 3600000 });
    expect(book.spotted(flight)).toBeNull();
  });
});

describe('undo', () => {
  test('before sync the addition is cancelled and nothing is ever sent', async () => {
    const { book, set, calls } = setup();
    set({ offline: true });
    // Another plane is first in the queue, so this one has not been tried.
    book.mark({ ...flight, hex: 'ffffff' });
    await book.send();
    const id = book.mark(flight)!;
    expect(book.remove(id)).toBe(true);
    set({ offline: false });
    await book.send();
    expect(calls.filter((c) => c.includes(id))).toEqual([]);
  });
  test('after sync a removal is queued, also offline, and only for that mark', async () => {
    const { book, set, kept } = setup();
    const a = book.mark({ ...flight, hex: 'ffffff' })!, b = book.mark(flight)!;
    await book.send();
    set({ offline: true });
    book.remove(b);
    await book.send();
    expect(book.get().log.map((e) => e.id)).toEqual([a]);
    expect(kept).toHaveLength(2);
    set({ offline: false });
    await book.send();
    expect(kept.map((e) => e.id)).toEqual([a]);
    book.close();
  });
  test('after a lost acknowledgement the mark that did arrive is removed', async () => {
    const { book, set, kept } = setup();
    set({ dropReply: true });
    const id = book.mark(flight)!;
    await book.send();
    book.remove(id);
    await book.send();
    expect([kept.length, book.get().log.length, book.get().pending]).toEqual([0, 0, 0]);
    book.close();
  });
  test('while the mark is on its way', async () => {
    const { book, kept } = setup();
    const id = book.mark(flight)!;
    book.remove(id);
    await book.send();
    expect([kept.length, book.get().pending]).toEqual([0, 0]);
  });
});

test('each server has its own cache and queue', async () => {
  const a = setup(), b = setup();
  a.set({ offline: true });
  a.book.mark(flight);
  await a.book.send();
  await b.book.load();
  await b.book.send();
  expect([b.calls.length, b.book.get().log.length, a.book.get().pending]).toEqual([0, 0, 1]);
  a.book.close();
});

test('a failed read keeps what is on the phone', async () => {
  const { book, set } = setup();
  book.mark(flight);
  await book.send();
  set({ offline: true });
  await book.load();
  expect(book.get()).toMatchObject({ failed: true, loading: false });
  expect(book.get().log).toHaveLength(1);
});

describe('where it was seen', () => {
  const place = { kind: 'away', lat: 45.123, lon: 6.457 } as const;
  test('kept with the mark, and rounded whatever comes in', async () => {
    const { book, kept } = setup();
    book.mark(flight, { ...place, lat: 45.123456 });
    await book.send();
    expect(kept[0].place).toEqual(place);
    expect(book.get().log[0].place).toEqual(place);
  });
  test('taken off offline, no retry brings it back', async () => {
    const { book, set, kept } = setup();
    set({ dropReply: true });
    const id = book.mark(flight, place)!;
    await book.send(); // it arrived, but nobody here knows
    set({ offline: true });
    expect(book.removePlace(id)).toBe(true);
    expect(book.get().log[0].place).toBeUndefined();
    expect(book.get().waiting.has(id)).toBe(true);
    await book.send(); // fails
    set({ offline: false });
    await book.send();
    expect(kept[0].place).toBeUndefined();
    expect(book.get()).toMatchObject({ pending: 0 });
  });
  test('taken off a mark the server folded into an earlier one', async () => {
    const { book, set, kept, calls } = setup();
    kept.push({ ...flight, id: 'early', at: T - 60000, place } as any);
    set({ offline: true });
    const id = book.mark(flight, place)!;
    book.removePlace(id);
    await book.send(); // fails
    set({ offline: false });
    await book.send();
    expect(calls.at(-1)).toBe('unplace early');
    expect(kept.map((e) => [e.id, e.place])).toEqual([['early', undefined]]);
  });
});
