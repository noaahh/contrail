import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createLogbook, sightingOf } from '../core/sightings.js';
import { logCache } from './log-cache.js';

const NOW = 1_800_000_000_000;
const plane = { hex: 'abc123', callsign: 'SWR8', type: 'A320' };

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
