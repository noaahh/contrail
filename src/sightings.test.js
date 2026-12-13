import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { logCache, createLogbook, ENCOUNTER_MS, sameEncounter, sightingOf, spottedIn } from './sightings.js';

const NOW = 1_800_000_000_000;
const plane = { hex: 'abc123', callsign: 'SWR8', type: 'A320', route: { origin: { code: 'ZRH', city: 'Zurich' }, destination: { code: 'JFK', city: 'New York' }, airline: 'Swiss' } };

test('a sighting from the selected snapshot or a pass row', () => {
  assert.deepEqual(sightingOf(plane, NOW, 'x'), {
    id: 'x', hex: 'abc123', at: NOW, callsign: 'SWR8', registration: null, type: 'A320', aircraft: null, airline: 'Swiss',
    origin: 'ZRH', destination: 'JFK', originCity: 'Zurich', destinationCity: 'New York', leg: 'ZRH → JFK',
  });
  const row = sightingOf({ hex: 'ABC', flight: 'EZY1 ', origin: 'GVA', destination: 'LGW', originCity: 'Geneva', model: 'Airbus A320' }, NOW, 'y');
  assert.deepEqual([row.hex, row.callsign, row.aircraft, row.leg, row.originCity], ['abc', 'EZY1', 'Airbus A320', 'GVA → LGW', 'Geneva']);
  assert.match(sightingOf({ hex: 'a' }).id, /^[0-9a-f]{16}$/);
});

test('one encounter: same aircraft, same flight, close in time', () => {
  const e = { hex: 'abc123', callsign: 'SWR8', at: NOW };
  assert.ok(sameEncounter(e, { hex: 'abc123', callsign: 'SWR8', at: NOW + ENCOUNTER_MS - 1 }));
  assert.ok(sameEncounter(e, { hex: 'abc123', callsign: null, at: NOW }));
  assert.ok(!sameEncounter(e, { hex: 'abc123', callsign: 'SWR9', at: NOW }));
  assert.ok(!sameEncounter(e, { hex: 'abc123', callsign: 'SWR8', at: NOW + ENCOUNTER_MS }));
  assert.ok(!sameEncounter(e, { hex: 'def456', callsign: 'SWR8', at: NOW }));
  const log = [{ id: 'new', ...e }, { id: 'old', ...e, at: NOW - 5 * ENCOUNTER_MS }];
  assert.equal(spottedIn(log, plane, NOW + 60000).id, 'new');
  assert.equal(spottedIn(log, plane, NOW + 2 * ENCOUNTER_MS), null);
});

// A server stand-in: each call waits until the test lets it through, or fails while offline.
function fakeServer() {
  const rows = new Map(), waiting = [];
  let offline = false;
  const call = (fn) => new Promise((resolve, reject) => waiting.push(() => {
    if (offline) return reject(new TypeError('Failed to fetch'));
    try { resolve(fn()); } catch (e) { reject(e); }
  }));
  return {
    rows, set offline(v) { offline = v; },
    api: {
      list: () => call(() => [...rows.values()].sort((a, b) => b.at - a.at)),
      put: (e) => call(() => {
        if (e.hex === 'refused') throw Object.assign(new Error('400'), { status: 400 });
        const kept = rows.get(e.id) ?? [...rows.values()].find((x) => sameEncounter(x, e));
        if (kept) return kept;
        rows.set(e.id, e);
        return e;
      }),
      remove: (id) => call(() => { rows.delete(id); return null; }),
    },
    // Let every waiting call through, and whatever they start, until it is quiet.
    async settle() {
      for (let i = 0; i < 50; i++) {
        await new Promise((r) => setTimeout(r, 0));
        if (!waiting.length) continue;
        waiting.splice(0).forEach((go) => go());
      }
    },
  };
}
const memory = (start = null) => { let v = start; return { load: () => v, save: (x) => { v = structuredClone(x); }, get value() { return v; } }; };

test('logbook: shown at once, a quick mark and undo reach the server in order', async () => {
  const s = fakeServer(), cache = memory();
  let now = NOW;
  const book = createLogbook({ api: s.api, cache, now: () => now });
  book.toggle(plane);
  assert.equal(book.get().spotted(plane).hex, 'abc123'); // before the server answers
  assert.ok(book.get().seen.has('abc123'));
  book.toggle(plane); // taken back while the mark is still on its way
  assert.equal(book.get().spotted(plane), null);
  await s.settle();
  assert.equal(s.rows.size, 0); // PUT, then DELETE: nothing left behind
  book.toggle(plane);
  await s.settle();
  // The next day it comes over again: a second sighting of the same aircraft.
  now += 24 * 3600000;
  assert.equal(book.get().spotted(plane), null);
  book.toggle(plane);
  await s.settle();
  assert.equal(s.rows.size, 2);
  assert.equal(book.get().log.length, 2);
  assert.equal(book.get().seen.size, 1);
  book.toggle(plane); // undo today's
  await s.settle();
  assert.deepEqual([...s.rows.values()].map((e) => e.at), [NOW]); // yesterday's stays
  assert.deepEqual(cache.value.outbox, []);
});

test('logbook: offline marks wait in storage and go out when back', async () => {
  const s = fakeServer(), cache = memory();
  s.offline = true;
  const a = createLogbook({ api: s.api, cache, now: () => NOW });
  a.load();
  a.toggle(plane);
  await s.settle();
  assert.equal(a.get().log.length, 1);
  assert.equal(cache.value.outbox.length, 1);
  // The page is closed and opened again, still offline: the mark is still there.
  const b = createLogbook({ api: s.api, cache, now: () => NOW });
  assert.equal(b.get().spotted(plane).hex, 'abc123');
  s.offline = false;
  b.load();
  await s.settle();
  assert.equal(s.rows.size, 1);
  assert.deepEqual(cache.value.outbox, []);
  assert.equal(b.get().log.length, 1);
});

test('logbook: a refused mark is dropped; a mark the server merged is undone by its id', async () => {
  const s = fakeServer();
  s.rows.set('other-phone', { id: 'other-phone', hex: 'abc123', callsign: 'SWR8', at: NOW - 60000 });
  const book = createLogbook({ api: s.api, cache: memory(), now: () => NOW });
  book.toggle({ hex: 'refused' });
  // Marked here before this page learned of the other phone's mark, then undone at once.
  book.toggle(plane);
  book.toggle(plane);
  await s.settle();
  assert.equal(book.get().log.length, 0);
  assert.equal(s.rows.size, 0);
});

test('a late callsign still recognizes an earlier registration or hex label', () => {
  for (const callsign of ['ABC123', 'HB-AAA']) {
    const e = { hex: 'ABC123', registration: 'HB-AAA', callsign, at: NOW };
    assert.equal(spottedIn([e], plane, NOW + 10000), e);
    assert.equal(sightingOf(e).callsign, null);
  }
});

test('two offline tabs keep their own marks until acknowledged', () => {
  const data = new Map();
  const storage = () => ({ get length() { return data.size; }, key: (i) => [...data.keys()][i],
    setItem: (k, v) => data.set(k, v), getItem: (k) => data.get(k), removeItem: (k) => data.delete(k) });
  const a = logCache('book', storage), b = logCache('book', storage);
  a.load(); b.load();
  a.save({ server: [], outbox: [{ op: 'mark', entry: { id: 'a' } }] });
  b.save({ server: [], outbox: [{ op: 'mark', entry: { id: 'b' } }] });
  const ids = () => logCache('book', storage).load().outbox.map((o) => o.entry.id);
  assert.deepEqual(ids(), ['a', 'b']);
  a.save({ server: [], outbox: [] });
  assert.deepEqual(ids(), ['b']);
});

test('rate limited sightings remain pending for retry', async () => {
  let retry = true;
  const book = createLogbook({ api: { put: async (e) => {
    if (retry) throw Object.assign(new Error('busy'), { status: 429 });
    return e;
  } }, cache: memory() });
  book.toggle(plane);
  await book.send();
  assert.equal(book.get().pending, 1);
  retry = false;
  await book.send();
  assert.equal(book.get().pending, 0);
  assert.equal(book.get().log.length, 1);
});

test('corrupt logbook or pending entries are discarded without breaking startup', () => {
  const data = new Map([
    ['book', '{}'],
    ['book:pending:badjson', '{not json'],
    ['book:pending:badop', JSON.stringify({ op: 'mark' })],
    ['book:pending:good', JSON.stringify({ key: 'good', order: 1, op: 'mark', entry: sightingOf(plane, NOW, 'ok1') })],
  ]);
  const storage = () => ({
    get length() { return data.size; },
    key: (i) => [...data.keys()][i],
    setItem: (k, v) => data.set(k, v),
    getItem: (k) => data.get(k) ?? null,
    removeItem: (k) => data.delete(k),
  });
  const cache = logCache('book', storage);
  const book = createLogbook({ api: { list: async () => [], put: async (e) => e, remove: async () => {} }, cache, now: () => NOW });
  assert.equal(book.get().log.length, 1);
  assert.equal(book.get().log[0].id, 'ok1');
  assert.equal(data.has('book:pending:badjson'), false);
  assert.equal(data.has('book:pending:badop'), false);
});
