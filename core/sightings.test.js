import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createLogbook, ENCOUNTER_MS, sameEncounter, sightingOf, spottedIn } from './sightings.js';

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
  const rows = new Map(), waiting = [], off = new Set(); // off: whose place was removed
  let offline = false, lost = false;
  const call = (fn) => new Promise((resolve, reject) => waiting.push(() => {
    if (offline) return reject(new TypeError('Failed to fetch'));
    try { resolve(fn()); } catch (e) { reject(e); }
  }));
  return {
    rows, set offline(v) { offline = v; }, loseNextAnswer() { lost = true; },
    api: {
      list: () => call(() => structuredClone([...rows.values()]).sort((a, b) => b.at - a.at)),
      put: (e) => call(() => {
        if (e.hex === 'refused') throw Object.assign(new Error('400'), { status: 400 });
        const kept = rows.get(e.id) ?? [...rows.values()].find((x) => sameEncounter(x, e));
        if (kept && e.place && !kept.place && !off.has(kept.id)) kept.place = e.place;
        if (kept) return structuredClone(kept);
        rows.set(e.id, structuredClone(e));
        if (lost) { lost = false; throw new TypeError('no answer'); }
        return structuredClone(e);
      }),
      remove: (id) => call(() => { rows.delete(id); return null; }),
      removePlace: (id) => call(() => {
        if (!rows.has(id)) throw Object.assign(new Error('404'), { status: 404 });
        off.add(id);
        delete rows.get(id).place;
        return null;
      }),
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

const AWAY = { kind: 'away', lat: 46.204, lon: 6.143 };
const placed = (s, cache = memory(), more = {}) => createLogbook({ api: s.api, cache, now: () => NOW, where: () => AWAY, ...more });

test('a mark keeps where you stand now, rounded; one for an earlier time does not', async () => {
  const s = fakeServer(), book = placed(s, memory(), { where: () => ({ ...AWAY, lat: 46.20439 }) });
  book.toggle(plane);
  assert.deepEqual(book.get().log[0].place, AWAY);
  book.toggle({ hex: 'def456', place: AWAY }, NOW - 60000);
  await s.settle();
  assert.deepEqual([...s.rows.values()].map((e) => e.place), [AWAY, undefined]);
  assert.equal('place' in sightingOf(plane, NOW, 'x'), false, 'not known, not there');
});

test('a place removed before the mark was sent never leaves the device', async () => {
  const s = fakeServer(), cache = memory(), sent = [];
  s.offline = true;
  const { put } = s.api;
  s.api.put = (e) => { sent.push(e); return put(e); };
  const book = placed(s, cache);
  book.toggle(plane);
  await s.settle();
  const { id } = book.get().log[0];
  sent.length = 0;
  book.removePlace(id);
  assert.deepEqual([book.get().log[0].place, book.get().log[0].placePending], [undefined, true]);
  assert.ok(!JSON.stringify(cache.value).includes('46.2'), 'nor stays in storage');
  s.offline = false;
  const again = placed(s, cache); // opened again later
  assert.equal(again.get().log[0].placePending, true);
  again.load();
  await s.settle();
  assert.ok(sent.length && sent.every((e) => !e.place));
  assert.deepEqual([s.rows.get(id).place, again.get().pending, again.get().log[0].placePending], [undefined, 0, undefined]);
});

test('a place removed while the mark is on its way, or after a mark whose answer was lost, stays removed', async () => {
  for (const lost of [false, true]) {
    const s = fakeServer(), book = placed(s);
    if (lost) s.loseNextAnswer();
    book.toggle(plane);
    if (lost) { await s.settle(); assert.deepEqual([...s.rows.values()][0].place, AWAY, 'arrived all the same'); }
    book.removePlace(book.get().log[0].id);
    await s.settle();
    await book.send();
    await s.settle();
    assert.deepEqual([s.rows.size, [...s.rows.values()][0].place, book.get().log[0].place, book.get().pending], [1, undefined, undefined, 0], `lost: ${lost}`);
  }
});

test('two clients: a removal reaches the other, whose old copy and late mark do not bring the place back', async () => {
  const s = fakeServer(), a = placed(s), cacheB = memory(), b = placed(s, cacheB);
  a.toggle(plane);
  await s.settle();
  b.load();
  await s.settle();
  const { id } = b.get().log[0];
  // B marks the same encounter offline and does not know it is one; A removes the place meanwhile.
  s.offline = true;
  const late = placed(s, memory());
  late.toggle(plane);
  await s.settle();
  s.offline = false;
  a.removePlace(id);
  await s.settle();
  await Promise.all([late.send(), s.settle()]);
  assert.deepEqual([s.rows.size, s.rows.get(id).place, late.get().log[0].id, late.get().log[0].place], [1, undefined, id, undefined]);
  assert.deepEqual(b.get().log[0].place, AWAY, 'an old copy');
  b.load();
  await s.settle();
  assert.equal(b.get().log[0].place, undefined);
});

test('a mark the server merged: its place is removed by the id it got, and one of a sighting taken back is done', async () => {
  const s = fakeServer();
  s.rows.set('other-phone', { id: 'other-phone', hex: 'abc123', callsign: 'SWR8', at: NOW - 60000, place: { kind: 'home' } });
  const book = placed(s);
  book.toggle(plane);
  book.removePlace(book.get().log[0].id);
  await s.settle();
  assert.equal(s.rows.get('other-phone').place, undefined);
  book.toggle({ hex: 'def456' });
  await s.settle();
  const { id } = book.get().log.find((e) => e.hex === 'def456');
  s.rows.delete(id); // by another client
  book.removePlace(id);
  await s.settle();
  assert.equal(book.get().pending, 0);
});
