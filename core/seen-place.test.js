import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { along } from './geo.js';
import { cleanPlace, placeFrom, placesWords, placeWords } from './seen-place.js';

const HOME = { lat: 47.3779, lon: 8.5403 }, NOW = 1_800_000_000_000;
const from = (m, deg) => along(HOME.lat, HOME.lon, deg, m);
const away = (m, deg) => cleanPlace({ kind: 'away', ...from(m, deg) });

test('a place is checked and rounded to three decimals', () => {
  assert.deepEqual(cleanPlace({ kind: 'away', lat: 46.20441, lon: -6.14369, accuracy: 5 }), { kind: 'away', lat: 46.204, lon: -6.144 });
  assert.deepEqual(cleanPlace({ kind: 'home', lat: 46.20441, lon: 6.1 }), { kind: 'home' }, 'home has no coordinates');
  assert.ok(Object.is(cleanPlace({ kind: 'away', lat: -0.0001, lon: 0 }).lat, 0));
  for (const bad of [null, undefined, 'home', {}, { kind: 'picked', lat: 1, lon: 2 }, { kind: 'away' }, { kind: 'away', lat: 91, lon: 0 }, { kind: 'away', lat: 0, lon: 181 }, { kind: 'away', lat: '46', lon: 6 }, { kind: 'away', lat: NaN, lon: 6 }]) {
    assert.equal(cleanPlace(bad), null, JSON.stringify(bad));
  }
});

test('only a fresh and sure position says where you were', () => {
  const at = (more) => placeFrom({ ...HOME, accuracy: 20, at: NOW - 5000, ...more }, HOME, NOW);
  assert.deepEqual(at(), { kind: 'home' });
  assert.deepEqual(at(from(99, 10)), { kind: 'home' });
  assert.equal(at(from(130, 10)).kind, 'away', 'a walk near home, on home\'s feed');
  assert.deepEqual([at({ at: NOW - 15000 })?.kind, at({ at: NOW - 15001 }), at({ accuracy: 100 })?.kind, at({ accuracy: 101 }), at({ accuracy: undefined }), at({ at: undefined }), placeFrom(null, HOME, NOW)],
    ['home', null, 'home', null, null, null, null]);
  assert.equal(placeFrom({ ...HOME, accuracy: 5, at: NOW }, null, NOW).kind, 'away', 'no home set');
});

test('the place in words', () => {
  assert.deepEqual([placeWords({ kind: 'home' }, HOME), placeWords(null, HOME), placeWords(away(5000, 0), null)], ['Home', 'Place unknown', 'Away from home']);
  assert.equal(placeWords(away(2400, 45), HOME), 'About 2.4 km north east of home');
  assert.equal(placeWords(away(140, 45), HOME), 'Near home');
  assert.match(placeWords(away(300, 180), HOME), /^About 0\.[34] km south of home$/);
  assert.equal(placeWords(away(9980, 90), HOME), 'About 10 km east of home');
  assert.equal(placeWords({ kind: 'away', lat: 40.64, lon: -73.78 }, HOME), 'About 6313 km north west of home', 'the way it starts, on the great circle');
});

test('a session in one line', () => {
  const a = away(2400, 45), b = away(2400, 90), home = { kind: 'home' };
  assert.equal(placesWords([a, { ...a }], HOME), 'About 2.4 km north east of home');
  assert.equal(placesWords([home, null], HOME), 'Home · some unknown');
  assert.equal(placesWords([home, a], HOME), 'Multiple places');
  assert.equal(placesWords([b, undefined, a], HOME), 'Multiple places · some unknown');
  assert.equal(placesWords([null, null], HOME), 'Place unknown');
});
