import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createPlaneLink } from './plane-link.js';

function setup(waitMs = 40) {
  let s = { ready: false, selectedHex: null, panel: 'menu', linked: null };
  const subs = new Set(), planes = new Set(), picked = [];
  const store = { get: () => s, set: (n) => { s = { ...s, ...n }; subs.forEach((f) => f()); }, subscribe: (f) => subs.add(f) };
  const actions = { select: (hex, o) => { if (!planes.has(hex)) return false; picked.push([hex, o]); store.set({ selectedHex: hex }); return true; } };
  return { store, planes, picked, open: createPlaneLink({ store, actions, waitMs }) };
}

test('selected once the scene is there and has the plane, once', () => {
  const { store, planes, picked, open } = setup();
  open('4B1805');
  assert.deepEqual(store.get().linked, { hex: '4b1805', state: 'waiting' });
  planes.add('4b1805');
  store.set({}); assert.equal(picked.length, 0, 'not ready');
  store.set({ ready: true });
  store.set({});
  assert.deepEqual(picked, [['4b1805', { look: true }]]);
  assert.deepEqual([store.get().linked, store.get().panel], [{ hex: '4b1805', state: 'shown' }, null]);
});

test('a plane that has gone is given up after a while, quietly', async () => {
  const { store, planes, picked, open } = setup();
  store.set({ ready: true });
  open('4b1805');
  await Bun.sleep(80);
  assert.deepEqual(store.get().linked, { hex: '4b1805', state: 'gone' });
  planes.add('4b1805'); store.set({});
  assert.equal(picked.length, 0);
});

test('picking another plane meanwhile wins, a second alert replaces the first, and nonsense is ignored', async () => {
  const { store, planes, open } = setup();
  store.set({ ready: true, selectedHex: 'aaaaaa' });
  for (const v of ['', 'x', '<script>', null, undefined, 5]) open(v);
  assert.equal(store.get().linked, null);
  open('4b1805');
  store.set({}); assert.equal(store.get().linked.state, 'waiting', 'what was selected before does not count');
  store.set({ selectedHex: 'bbbbbb' });
  assert.equal(store.get().linked, null);
  open('4b1805'); planes.add('cccccc'); open('cccccc');
  assert.deepEqual(store.get().linked, { hex: 'cccccc', state: 'shown' });
  await Bun.sleep(80);
  assert.equal(store.get().linked.state, 'shown');
});
