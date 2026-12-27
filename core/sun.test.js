import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { sunlitAbove, sunPosition, sunTimes, twilightLine } from './sun.js';

const LONDON = [51.5074, -0.1278], EDINBURGH = [55.9533, -3.1883], NEW_YORK = [40.7128, -74.006], TROMSO = [69.6492, 18.9553];
const utc = (s) => Date.parse(`${s}Z`);
const near = (ms, s, minutes = 3) => assert.ok(Math.abs(ms - utc(s)) <= minutes * 60000, `${new Date(ms).toISOString()} vs ${s}Z`);

// Published times (timeanddate.com): London midsummer 04:43 and 21:21 BST, New York midwinter
// 07:17 and 16:32 EST. Twilight from the NOAA algorithm (Python astral 3): New York civil dusk
// 22:03, nautical 22:38, astronomical 23:11 UTC; London nautical dusk 22:25 UTC, no astronomical.
test('sunrise and sunset match published times', () => {
  const ldn = sunTimes(utc('2024-06-21T12:00:00'), ...LONDON);
  near(ldn.sunrise, '2024-06-21T03:43:00');
  near(ldn.sunset, '2024-06-21T20:21:00');
  const nyc = sunTimes(utc('2024-12-21T17:00:00'), ...NEW_YORK);
  near(nyc.sunrise, '2024-12-21T12:17:00');
  near(nyc.sunset, '2024-12-21T21:32:00');
  near(nyc.civilDusk, '2024-12-21T22:03:23');
  near(nyc.nauticalDusk, '2024-12-21T22:37:43');
  near(nyc.astroDusk, '2024-12-21T23:11:01');
  assert.ok(nyc.civilDusk < nyc.nauticalDusk && nyc.nauticalDusk < nyc.astroDusk);
  assert.ok(nyc.astroDawn < nyc.nauticalDawn && nyc.nauticalDawn < nyc.civilDawn && nyc.civilDawn < nyc.sunrise);
});

test('a London midsummer night never gets fully dark; polar night and midnight sun', () => {
  const ldn = sunTimes(utc('2024-06-21T12:00:00'), ...LONDON);
  assert.equal(ldn.astroDusk, null);
  near(ldn.nauticalDusk, '2024-06-21T22:24:31');
  const winter = sunTimes(utc('2024-12-21T11:00:00'), ...TROMSO);
  assert.equal(winter.sunrise, null);
  assert.equal(winter.sunset, null);
  assert.ok(winter.civilDawn && winter.civilDusk, 'some twilight at noon');
  const summer = sunTimes(utc('2024-06-21T11:00:00'), ...TROMSO);
  assert.equal(summer.sunset, null);
});

test('the sun stands 61.9° high at a London midsummer noon, in the south', () => {
  const noon = sunTimes(utc('2024-06-21T12:00:00'), ...LONDON).noon;
  near(noon, '2024-06-21T12:02:00');
  const { altitude, azimuth } = sunPosition(noon, ...LONDON);
  assert.ok(Math.abs(altitude - 61.94) < 0.3, altitude);
  assert.ok(Math.abs(azimuth - 180) < 1, azimuth);
  assert.ok(sunPosition(utc('2024-06-21T00:00:00'), ...LONDON).altitude < -10);
  assert.ok(Math.abs(sunPosition(utc('2024-06-21T03:43:00'), ...LONDON).altitude + 0.833) < 0.5);
});

test('a plane stays sunlit for a while after sunset on the ground', () => {
  assert.equal(sunlitAbove(5, 10000), false, 'the sun is up anyway');
  assert.equal(sunlitAbove(-2, 10000), true, 'from 10 km the horizon dips by about 3.2°');
  assert.equal(sunlitAbove(-4.5, 10000), false);
  assert.equal(sunlitAbove(-2, 500), false, 'too low');
});

test('the twilight line for Tonight', () => {
  const fmt = (ms) => new Date(ms).toISOString().slice(11, 16);
  const today = sunTimes(utc('2024-12-21T17:00:00'), ...NEW_YORK), tomorrow = sunTimes(utc('2024-12-22T17:00:00'), ...NEW_YORK);
  assert.match(twilightLine(today, tomorrow, utc('2024-12-21T15:00:00'), fmt), /^Sunset at 21:3\d, dark from 22:3\d\.$/);
  assert.match(twilightLine(today, tomorrow, utc('2024-12-21T22:00:00'), fmt), /^The sun set at 21:3\d; dark from 22:3\d\.$/);
  assert.match(twilightLine(today, tomorrow, utc('2024-12-22T02:00:00'), fmt), /^Sunrise tomorrow at 12:1\d\.$/);
  assert.match(twilightLine(today, tomorrow, utc('2024-12-21T10:00:00'), fmt), /^Sunrise at 12:1\d\.$/);
  const ldn = sunTimes(utc('2024-06-21T12:00:00'), ...LONDON);
  assert.match(twilightLine(ldn, ldn, utc('2024-06-21T15:00:00'), fmt), /^Sunset at 20:2\d, dark from 22:2\d\.$/);
  const edi = sunTimes(utc('2024-06-21T12:00:00'), ...EDINBURGH);
  assert.match(twilightLine(edi, edi, utc('2024-06-21T15:00:00'), fmt), /it does not get fully dark tonight/);
  const polar = sunTimes(utc('2024-12-21T11:00:00'), ...TROMSO);
  assert.match(twilightLine(polar, polar, utc('2024-12-21T11:00:00'), fmt), /does not rise today/);
});
