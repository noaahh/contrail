import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { alertView, passWords } from './alert-copy.js';

const NOW = Date.parse('2026-12-01T19:40:00Z');
const words = (s, startBearing, startElevation, more) => {
  // The best moment is elsewhere, and must not be what the words are about.
  const { title, body } = passWords({ name: 'Iberia A319', dest: null, reason: null, timeZone: 'Europe/Zurich', startAt: NOW + s * 1000, bestAt: NOW + (s + 60) * 1000,
    bearing: 100, elevation: 89, startBearing, startElevation, ...more }, NOW);
  return [title, body];
};

test('the words of an alert: the six examples of the design', () => {
  assert.deepEqual(words(240, 225, 40, { dest: 'Madrid' }), ['Iberia A319 over home in about 4 min', 'Look south west, halfway up. Madrid bound.']);
  assert.deepEqual(words(180, 90, 20, { name: 'Swiss A330', dest: 'Zurich', reason: 'new' }), ['Swiss A330 over home in about 3 min', 'Look east, low in the sky. A new type for you.']);
  assert.deepEqual(words(235, 315, 60, { name: 'Edelweiss A350', reason: 'rare' }), ['Edelweiss A350 over home in about 4 min', 'Look north west, high in the sky. Rare here.']);
  assert.deepEqual(words(59, 270, 20, { name: 'Lufthansa A320', dest: 'Munich' }), ['Lufthansa A320 over home in under a minute', 'Look west, low in the sky. Heading to Munich.']);
  assert.deepEqual(words(120, 10, 75, { name: 'Emirates A380', reason: 'again' }), ['Emirates A380 over home in about 2 min', 'Look almost straight overhead. You’ve seen this plane before.']);
  assert.deepEqual(words(480, 0, 40, { name: 'KLM 737', dest: 'Milan', reason: 'rare' }), ['KLM 737 · May pass over home around 20:48', 'Look north, halfway up. Its path may change.']);
});

test('nothing known but where to look; five minutes is still a time, not a guess', () => {
  assert.deepEqual(words(300, 180, 12), ['Iberia A319 over home in about 5 min', 'Look south, low on the horizon.']);
  assert.match(words(301, 180, 12)[0], /around 20:45$/);
});

test('what clients get of a pass names no device', () => {
  const view = alertView({ id: 'a', hex: 'b', deviceId: 'phone-0001', reason: 'rare', timeZone: 'Europe/Zurich', startAt: 1, bestAt: 2, endAt: 3, bearing: 4, elevation: 5, startBearing: 6 });
  assert.deepEqual(Object.keys(view), ['id', 'hex', 'name', 'callsign', 'registration', 'type', 'airline', 'origin', 'destination', 'originCity', 'destinationCity', 'startAt', 'bestAt', 'endAt', 'bearing', 'elevation']);
});
