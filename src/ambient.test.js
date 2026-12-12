import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { IDLE_MS, MIN_TRACK_MS, TURN_MS, initial, input, tick } from './ambient.js';

const ctx = (extra) => ({ enabled: true, blocked: false, next: 'a', present: true, ...extra });

test('waits for the idle time, turns slowly, then tracks', () => {
  let s = initial(0), r;
  r = tick(s, IDLE_MS - 1000, ctx());
  assert.equal(r.effect, null);
  r = tick(r.state, IDLE_MS, ctx());
  assert.deepEqual(r.effect, { turnTo: 'a' });
  assert.equal(r.state.mode, 'turning');
  s = r.state;
  assert.equal(tick(s, IDLE_MS + TURN_MS - 1, ctx()).effect, null);
  r = tick(s, IDLE_MS + TURN_MS, ctx());
  assert.deepEqual(r.effect, { track: 'a' });
  assert.equal(r.state.mode, 'tracking');
});

test('nothing to watch: keeps waiting', () => {
  const r = tick(initial(0), IDLE_MS * 2, ctx({ next: null }));
  assert.equal(r.state.mode, 'waiting');
  assert.equal(r.effect, null);
});

test('moves on to the next plane once this one has passed and had its time', () => {
  const tracking = { mode: 'tracking', since: 0, hex: 'a' };
  assert.equal(tick(tracking, 1000, ctx({ next: 'a' })).effect, null, 'still the next pass');
  assert.equal(tick(tracking, MIN_TRACK_MS - 1, ctx({ next: 'b' })).effect, null, 'not long enough yet');
  assert.deepEqual(tick(tracking, MIN_TRACK_MS, ctx({ next: 'b' })).effect, { turnTo: 'b' });
  assert.deepEqual(tick(tracking, 1000, ctx({ next: 'b', present: false })).effect, { turnTo: 'b' }, 'gone: straight on');
  const gone = tick(tracking, 1000, ctx({ next: null, present: false }));
  assert.equal(gone.effect, 'release');
  assert.equal(gone.state.mode, 'waiting');
});

test('any input hands control back and restarts the wait', () => {
  const tracking = { mode: 'tracking', since: 0, hex: 'a' };
  const r = input(tracking, 5000);
  assert.equal(r.effect, 'release');
  assert.deepEqual(r.state, initial(5000));
  assert.equal(input(initial(0), 10).effect, null, 'nothing to release while waiting');
  assert.equal(tick(r.state, 5000 + IDLE_MS - 1, ctx()).effect, null, 'the full wait again');
});

test('switched off or blocked: releases and waits', () => {
  const turning = { mode: 'turning', since: 0, hex: 'a' };
  assert.equal(tick(turning, 100, ctx({ enabled: false })).effect, 'release');
  const r = tick(turning, 100, ctx({ blocked: true }));
  assert.equal(r.effect, 'release');
  assert.deepEqual(r.state, initial(100));
  assert.equal(tick(initial(0), IDLE_MS * 3, ctx({ blocked: true })).effect, null, 'blocked: the wait restarts each tick');
});
