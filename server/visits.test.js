import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createVisits, MAX_VISITS, placeOf, VISIT_IDLE_MS } from './visits.js';

const HOME = { lat: 47.3779, lon: 8.5403 };
const at = (query) => placeOf(new URLSearchParams(query), HOME, 15);

test('placeOf: home unless a valid place further than nearNm from home, snapped to 0.1°', () => {
  for (const q of ['', 'lat=46.2', 'lon=7.1', 'lat=&lon=', 'lat=abc&lon=7', 'lat=95&lon=7', 'lat=46&lon=181', 'lat=Infinity&lon=7']) {
    assert.equal(at(q), null, q);
  }
  assert.equal(at(`lat=${HOME.lat + 0.1}&lon=${HOME.lon}`), null, '11 km away: home');
  assert.deepEqual(at('lat=46.2049&lon=6.1432'), { lat: 46.2, lon: 6.1 });
  assert.deepEqual(at('lat=-33.86&lon=151.21'), { lat: -33.9, lon: 151.2 });
  assert.deepEqual(at('lat=0&lon=0'), { lat: 0, lon: 0 }, 'zero is a place');
});

// Areas as server/app.js opens them, with clients and lastWatched set by hand.
function setup() {
  const opened = [], stopped = [];
  const visits = createVisits({
    open(centre) {
      const a = { centre, n: 0, seen: Date.now(), clients: () => a.n, lastWatched: (now = Date.now()) => (a.n ? now : a.seen), stop: () => stopped.push(centre) };
      opened.push(a);
      return a;
    },
  });
  const keys = () => visits.list().map((a) => `${a.centre.lat},${a.centre.lon}`);
  return { visits, opened, stopped, keys };
}

test('createVisits: one area per cell, at most MAX_VISITS, the idlest without a stream makes room', () => {
  assert.equal(MAX_VISITS, 2);
  const { visits, opened, stopped, keys } = setup();
  const a = visits.get({ lat: 46.2, lon: 6.1 });
  assert.equal(visits.get({ lat: 46.2, lon: 6.1 }), a, 'same cell, same area');
  const b = visits.get({ lat: 45.5, lon: 9.2 });
  a.seen = 1000; b.seen = 2000;
  visits.get({ lat: 48.1, lon: 11.6 });
  assert.deepEqual(stopped, [{ lat: 46.2, lon: 6.1 }], 'the one looked at longest ago');
  assert.deepEqual(keys(), ['45.5,9.2', '48.1,11.6']);
  for (const x of visits.list()) x.n = 1;
  assert.equal(visits.get({ lat: 50, lon: 8.6 }), null, 'every area has a stream: no room');
  assert.equal(opened.length, 3);
  visits.list()[0].n = 0;
  assert.ok(visits.get({ lat: 50, lon: 8.6 }));
  assert.deepEqual(keys(), ['48.1,11.6', '50,8.6']);
  visits.close();
  assert.equal(stopped.length, 4);
  assert.deepEqual(visits.list(), []);
});

test('createVisits: reap closes areas without a stream not looked at for VISIT_IDLE_MS', () => {
  const { visits, stopped, keys } = setup();
  const t = Date.now();
  const a = visits.get({ lat: 46.2, lon: 6.1 }), b = visits.get({ lat: 45.5, lon: 9.2 });
  a.seen = t; b.seen = t; b.n = 1;
  visits.reap(t + VISIT_IDLE_MS - 1);
  assert.equal(stopped.length, 0);
  visits.reap(t + VISIT_IDLE_MS + 1);
  assert.deepEqual(keys(), ['45.5,9.2'], 'the one with a stream stays');
  b.n = 0; b.seen = t + VISIT_IDLE_MS;
  visits.reap(t + VISIT_IDLE_MS + 1);
  assert.equal(stopped.length, 1, 'its stream only just closed');
});
