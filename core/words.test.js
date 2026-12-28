import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { age, aircraftName, countdown, dataLine, direction, height, inTime, km, nextSentence, nextTitle, passWhere, phase, planeSentence, sightSentence, whereNow } from './words.js';
import { airlineName, placeName, typeNames } from './names.js';

test('directions and heights in words', () => {
  assert.equal(direction(0), 'north');
  assert.equal(direction(359), 'north');
  assert.equal(direction(135), 'south east');
  assert.equal(direction(-90), 'west');
  assert.equal(direction(292), 'west');
  assert.equal(direction(293), 'north west');
  assert.equal(height(2), 'just above the horizon');
  assert.equal(height(12), 'low on the horizon');
  assert.equal(height(45), 'about halfway up the sky');
  assert.equal(height(85), 'almost straight overhead');
  assert.equal(height(45, true), 'halfway up');
});

test('distances: metres close by, one decimal to 10 km, whole km beyond', () => {
  assert.equal(km(40), '100 m');
  assert.equal(km(230), '200 m');
  assert.equal(km(960), '1.0 km');
  assert.equal(km(3700), '3.7 km');
  assert.equal(km(15400), '15 km');
});

test('countdown: now, m:ss, and about N min when far or rough', () => {
  assert.equal(countdown(12), 'now');
  assert.equal(countdown(98), '1:38');
  assert.equal(countdown(236), '3:56');
  assert.equal(countdown(310, true), 'about 5 min');
  assert.equal(countdown(900), 'about 15 min');
});

test('inTime: a preposition only when there is a time to put it before', () => {
  assert.equal(inTime(12), 'now');
  assert.equal(inTime(29.9), 'now');
  assert.equal(inTime(98), 'in 1:38');
  assert.equal(inTime(310, true), 'in about 5 min');
  assert.equal(inTime(900), 'in about 15 min');
});

test('names: airline and type family, degrading to callsign, registration, unknown', () => {
  assert.equal(aircraftName({ callsign: 'SWR3LA', type: 'BCS3' }), 'Swiss A220');
  assert.equal(aircraftName({ callsign: 'VLG7KM', type: 'A320' }), 'Vueling A320');
  assert.equal(aircraftName({ callsign: 'XYZ123', airline: 'Bench International Air Lines', type: 'B77W' }), 'Bench 777');
  assert.equal(aircraftName({ callsign: 'HBPOS', type: 'C172', registration: 'HB-POS' }), 'Cessna 172');
  assert.equal(aircraftName({ callsign: 'SWR12', }), 'Swiss flight');
  assert.equal(aircraftName({ callsign: 'ABC12 ' }), 'ABC12');
  assert.equal(aircraftName({ registration: 'HB-JCA' }), 'HB-JCA');
  assert.equal(aircraftName({}), 'Unknown aircraft');
  // unknown ICAO type: the lookup's model, else the feed's description
  assert.equal(aircraftName({ callsign: 'DLH1', type: 'ZZZZ', model: 'Airbus A350-900' }), 'Lufthansa A350-900');
  assert.equal(aircraftName({ type: 'ZZZZ', desc: 'AIRBUS A-350-900' }), 'Airbus A-350-900');
  assert.equal(typeNames('A21N').family, 'Airbus A320 family');
  assert.equal(typeNames(null), null);
  assert.equal(airlineName('HBPOS', null), null);
  assert.equal(airlineName('ABC12', 'Vueling Airlines'), 'Vueling');
  assert.equal(placeName('Zurich Airport'), 'Zurich');
  assert.equal(placeName('Aéroport de Genève'), 'Genève');
  assert.equal(placeName('Rio de Janeiro International Airport'), 'Rio de Janeiro');
});

test('what it is doing', () => {
  assert.equal(phase({ vs: 2400, altFt: 11400, progress: 0.05, origin: 'Zurich' }), 'Climbing out of Zurich');
  assert.equal(phase({ vs: -900, altFt: 6000, progress: 0.95, destination: 'Geneva' }), 'On its way down to Geneva');
  assert.equal(phase({ vs: 0, altFt: 37000 }), 'Cruising high');
  assert.equal(phase({ vs: 2400, altFt: 11400 }), 'Climbing');
  assert.equal(phase({ vs: 0, altFt: 2500 }), 'Flying low');
  assert.equal(whereNow({ dist: 15200, bearing: 92, elevation: 8 }), '15 km east of you and low on the horizon');
  assert.equal(whereNow({ dist: 400, bearing: 0, elevation: 80 }), 'right above you');
  // close but low (a plane on approach): not "right above you"
  assert.equal(whereNow({ dist: 800, bearing: 0, elevation: 20 }), 'close by, low in the sky');
});

test('the plane card sentence, with and without a pass', () => {
  const s = {
    vs: 2400, altFt: 11400, now: { dist: 15200, bearing: 92, elevation: 8 },
    route: { progress: 0.05, origin: { city: 'Zurich' }, destination: { city: 'Geneva' } },
    closest: { t: 98, dist: 3700, bearing: 140, elevation: 42 }, approaching: true,
  };
  assert.equal(planeSentence(s), 'Climbing out of Zurich, 15 km east of you and low on the horizon. It passes 3.7 km to your south east in 1:38, about halfway up the sky.');
  // at its closest: no "in now", and no second distance that repeats the first half
  const closest = { ...s, now: { dist: 1600, bearing: 90, elevation: 62 }, closest: { t: 12, dist: 1600, bearing: 90, elevation: 62 } };
  assert.equal(planeSentence(closest), 'Climbing out of Zurich, 1.6 km east of you and high in the sky. This is as close as it comes.');
  for (const t of [0, 1, 29, 29.5]) assert.doesNotMatch(planeSentence({ ...closest, closest: { ...closest.closest, t } }), /\bin now\b/);
  assert.match(planeSentence({ ...s, closest: { ...s.closest, t: 30 } }), /It passes 3\.7 km to your south east in 0:30, about halfway up the sky\.$/);
  assert.match(planeSentence({ ...s, closest: { ...s.closest, t: 700 } }), /in about 12 min, about halfway up the sky\.$/);
  assert.equal(planeSentence({ ...s, route: null, closest: null, approaching: false }),
    'Climbing, 15 km east of you and low on the horizon. It is moving away from you.');
  assert.equal(planeSentence({ ...s, route: 'error', closest: null, approaching: null }), 'Climbing, 15 km east of you and low on the horizon.');
});

test('next pass card and list line', () => {
  const p = { name: 'Vueling A320', dest: 'Barcelona', t: 236, approx: false, from: 140, bearing: 150, elevation: 78 };
  assert.equal(nextTitle(p), 'Vueling A320 in 3:56');
  assert.equal(nextTitle({ ...p, t: 10 }), 'Vueling A320, passing now');
  assert.equal(nextTitle({ ...p, t: 400, approx: true }), 'Vueling A320 in about 7 min');
  assert.equal(nextSentence(p), 'From the south east, almost straight overhead. Barcelona bound.');
  assert.equal(nextSentence({ ...p, dest: null, from: null, sunlit: true }), 'Almost straight overhead. Still in sunlight up there.');
  assert.equal(passWhere(p), 'South east, overhead');
});

test('flight data in one line', () => {
  assert.equal(dataLine({ level: 'FL114', gs: 293.2, vs: 2410, track: 235.4 }), 'FL114 · 293 kt · climbing 2,400 fpm · track 235°');
  assert.equal(dataLine({ level: '3,000 ft', gs: null, vs: 0, track: null }), '3,000 ft · level');
});

test('when a chosen plane can be seen well', () => {
  assert.equal(sightSentence({ start: 130, end: 280 }, 'hill'), 'Well in sight in 2:10, for 2:30.');
  assert.equal(sightSentence({ start: 0, end: 280 }), 'Well in sight for another 4:40.');
  assert.equal(sightSentence({ start: 0, end: 12 }), 'Well in sight only a moment longer.');
  assert.equal(sightSentence(null, 'hill'), 'Your hills hide it.');
  assert.equal(sightSentence(null, null), null);
});

test('how long ago: tenths of a second at first, then rounder', () => {
  assert.deepEqual([400, 12000, 180000].map(age), ['0.4 s', '12 s', '3 min']);
});
