import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { collection, destinations, familyOf, fit, isRare, journal, legCodes, often, parseLeg, weekLine } from './collection.js';
import { timeline, todayLine } from './tonight.js';

const DAY = 86400000, NOW = new Date(2026, 11, 11, 21, 14).getTime();
const STATS = {
  totals: { passes: 120, since: NOW - 30 * DAY, today: 34 },
  types: [
    { type: 'A320', model: 'Airbus A320', n: 60 }, { type: 'A21N', model: null, n: 20 }, { type: 'B789', n: 25 },
    { type: 'A359', n: 12 }, { type: 'PC24', n: 3 }, { type: 'A388', n: 1, last: NOW - DAY }, { type: 'BCS3', n: 9 },
  ],
  perDay: [{ day: '2026-12-01', n: 40 }, { day: '2026-12-10', n: 30 }, { day: '2026-12-11', n: 34 }],
  busiestHours: [{ hour: 7, n: 10 }, { hour: 19, n: 30 }],
  rarestTypes: [{ type: 'A388', model: 'Airbus A380', n: 1, last: NOW - DAY }],
  newTypes: [{ type: 'PC24', first: NOW - 2 * 3600000 }],
};
const LOG = [
  { hex: 'a', at: NOW - DAY, callsign: 'SWR1', type: 'BCS3' },
  { hex: 'b', at: NOW - 2 * DAY, callsign: 'VLG2', type: 'A320' },
  { hex: 'c', at: NOW - 3 * DAY, callsign: 'EZY3', type: 'A21N' },
  { hex: 'd', at: NOW - 4 * DAY, callsign: 'UAE4', type: 'A388' },
  { hex: 'e', at: NOW - 5 * DAY, callsign: 'HBXYZ', registration: 'HB-XYZ' }, // no type known
];

test('rare needs enough history', () => {
  assert.equal(isRare('A388', STATS), true);
  assert.equal(isRare('ZZZZ', STATS), true, 'never passed over');
  assert.equal(isRare('A320', STATS), false);
  assert.equal(isRare('A388', { ...STATS, totals: { passes: 10 } }), false);
  assert.equal(isRare(null, STATS), false);
  assert.equal(familyOf('a319'), 'Airbus A320 family');
  // By the family: an A321 that never came is not rare where A320s pass all day.
  assert.equal(isRare('A321', STATS), false);
  assert.equal(collection([{ hex: 'a', at: NOW, type: 'A321' }], STATS, NOW).types[0].rare, false);
  assert.doesNotMatch(weekLine({ ...STATS, rarestTypes: [{ type: 'A321', n: 1, last: NOW }] }, NOW), /rarest/);
});

test('a type without a name of its own is one type, however its model is spelled', () => {
  const log = [{ hex: 'a', at: 2, type: 'J328', aircraft: 'Dornier Do 328 Jet 310' }, { hex: 'b', at: 1, type: 'J328', aircraft: 'Dornier 328-300' }];
  assert.deepEqual(collection(log, null, NOW).types.map((t) => [t.family, t.n]), [['Dornier 328-300', 2]]);
  assert.equal(journal(log)[0].recap.includes('Your first Dornier 328-300.'), true);
});

test('how often, in words', () => {
  assert.equal(often(100, 30), 'several times a day');
  assert.equal(often(50, 30), 'about twice a day');
  assert.equal(often(25, 30), 'most days');
  assert.equal(often(12, 30), 'a few times a week');
  assert.equal(often(3, 30), 'now and then');
  assert.equal(often(1, 30), 'rarely');
});

test('collection: counts, families, firsts, rare and still to catch', () => {
  const c = collection(LOG, STATS, NOW);
  assert.deepEqual(c.counts, { planes: 5, sightings: 5, types: 3, airlines: 4 });
  assert.deepEqual(c.types.map((t) => [t.family, t.n]), [['Airbus A320 family', 2], ['Airbus A220', 1], ['Airbus A380', 1]]);
  assert.deepEqual(c.firsts.map((t) => t.family), ['Airbus A220', 'Airbus A320 family', 'Airbus A380']);
  assert.deepEqual(c.rare.map((t) => t.family), ['Airbus A380']);
  assert.deepEqual(c.toCatch, [
    { family: 'Boeing 787', n: 25, note: 'passes most days' },
    { family: 'Airbus A350', n: 12, note: 'passes a few times a week' },
    { family: 'Pilatus PC-24', n: 3, note: 'passes now and then' },
  ]);
  const again = collection([{ hex: 'b', at: NOW, callsign: 'VLG9', type: 'A320' }, ...LOG], STATS, NOW);
  assert.deepEqual(again.counts, { planes: 5, sightings: 6, types: 3, airlines: 4 }, 'the same aircraft twice is one plane');
  assert.equal(again.types[0].n, 2);
  const empty = collection([], null, NOW);
  assert.deepEqual(empty.counts, { planes: 0, sightings: 0, types: 0, airlines: 0 });
  assert.deepEqual(empty.toCatch, []);
});

test('week line', () => {
  assert.equal(weekLine(STATS, NOW), '64 planes passed over you this week, busiest around 19:00. The rarest visitor was an Airbus A380.');
  assert.equal(weekLine({ totals: { passes: 0 } }, NOW), null);
});

test('tonight: coming up and passed over, in words', () => {
  const passes = [{ hex: 'x', name: 'Swiss A220', dest: 'Geneva', t: 98, approx: false, bearing: 140, elevation: 42, type: 'BCS3' },
    { hex: 'y', name: 'Emirates A380', dest: null, t: 400, approx: true, bearing: 180, elevation: 70, type: 'A388' }];
  const history = [
    { hex: 'h1', at: NOW - 8 * 60000, callsign: 'BEL7', type: 'A320', origin: 'ZRH', destination: 'BRU', originCity: 'Zurich', destinationCity: 'Brussels', dist: 1500, bearing: 315, maxElev: 40 },
    { hex: 'a', at: NOW - 16 * 60000, callsign: 'SWR1', type: 'BCS3', dist: 600, bearing: 0, maxElev: 70 },
    { hex: 'h3', at: STATS.newTypes[0].first, callsign: 'HBVVA', type: 'PC24', dist: 4000, bearing: 270, maxElev: 9 },
  ];
  const t = timeline({ passes, history, log: [history[1]], stats: STATS });
  assert.deepEqual(t.coming[0], { hex: 'x', who: 'Swiss A220 to Geneva', where: 'South east, halfway up', when: '1:38', rare: false, sunlit: false });
  assert.equal(t.coming[1].when, 'about 7 min');
  assert.equal(t.coming[1].rare, true);
  assert.equal(t.passed[0].who, 'Brussels Airlines A320');
  assert.equal(t.passed[0].where, 'Zurich to Brussels · 1.5 km north west, halfway up');
  assert.equal(t.passed[1].where, 'Overhead, 70° up · spotted');
  assert.equal(t.passed[2].where, '4.0 km west, low · first time seen');
  assert.equal(t.passed[2].who, 'Pilatus PC-24');
  assert.match(t.passed[0].when, /\d\d:\d\d/);
  assert.equal(todayLine(STATS), '34 planes passed over you today. Usually busiest around 19:00.');
  assert.equal(todayLine(null, 0), 'Nothing has passed over you yet today.');
  assert.equal(todayLine(null), null);
});

const MIN = 60000, EVENING = new Date(2026, 11, 11, 19, 0).getTime();
const PLACES = {
  ZRH: { name: 'Zurich Airport', city: 'Zurich', lat: 47.46, lon: 8.55 },
  LHR: { name: 'London Heathrow Airport', city: 'London', lat: 51.47, lon: -0.45 },
  JFK: { name: 'John F Kennedy International Airport', city: 'New York', lat: 40.64, lon: -73.78 },
};
// Two sessions: three planes this evening (one seen again), one the morning before.
const SIGHTINGS = [
  { hex: 'b', at: EVENING + 40 * MIN, callsign: 'SWR8', type: 'A320', leg: 'ZRH → LHR' },
  { hex: 'f', at: EVENING + 20 * MIN, callsign: 'SWR14', type: 'B789', leg: 'JFK → ZRH', registration: 'HB-JNA' },
  { hex: 'g', at: EVENING, callsign: 'BAW713', type: 'A320', leg: 'ZRH → LHR' },
  { hex: 'b', at: EVENING - 11 * 3600000, callsign: 'SWR3', type: 'A320', leg: 'ZRH → XXXX' },
  { hex: 'h', at: EVENING - 11 * 3600000 - 10 * MIN, callsign: 'HBABC', leg: null },
];

test('legs from the logbook', () => {
  assert.deepEqual(parseLeg('ZRH → LHR'), { from: 'ZRH', to: 'LHR' });
  assert.deepEqual(parseLeg('lszh->egll'), { from: 'LSZH', to: 'EGLL' });
  assert.deepEqual(parseLeg('undefined → LHR'), { from: null, to: 'LHR' });
  assert.equal(parseLeg(' → '), null);
  assert.equal(parseLeg(null), null);
  assert.deepEqual(legCodes(SIGHTINGS), ['JFK', 'LHR', 'XXXX', 'ZRH']);
});

test('journal: sessions with a recap, sightings in order, firsts marked', () => {
  const [tonight, morning, ...rest] = journal(SIGHTINGS, { stats: STATS, places: PLACES });
  assert.equal(rest.length, 0);
  assert.match(tonight.title, /evening$/);
  assert.match(morning.title, /morning$/);
  assert.equal(tonight.recap, '3 planes over 40 minutes. Your first Boeing 787. 2 were heading to London.');
  assert.deepEqual(tonight.sightings.map((s) => s.hex), ['g', 'f', 'b']);
  assert.equal(tonight.sightings[1].who, 'Swiss 787');
  assert.equal(tonight.sightings[1].route, 'New York to Zurich');
  assert.equal(tonight.sightings[1].detail, 'Boeing 787 · HB-JNA · SWR14');
  assert.equal(morning.recap, '2 planes over 10 minutes. Your first Airbus A320 family.');
  assert.equal(morning.sightings[1].route, 'Zurich to XXXX', 'an unknown airport keeps its code');
  assert.equal(morning.sightings[0].route, null);
  // What the logbook needs to show and remove a sighting's place.
  const at = Date.now(), [, row] = journal([{ id: 's1', hex: 'a', at, place: { kind: 'home' }, placePending: true }, { id: 's2', hex: 'b', at: at - 1 }])[0].sightings;
  assert.deepEqual([row.id, row.place, row.placePending], ['s1', { kind: 'home' }, true]);
  // Without places or stats it still reads.
  assert.equal(journal(SIGHTINGS)[0].recap, '3 planes over 40 minutes. Your first Boeing 787. 2 were heading to LHR.');
  assert.equal(journal([SIGHTINGS[1]])[0].recap, 'One plane, a Swiss 787. Your first Boeing 787.');
  assert.deepEqual(journal([]), []);
});

test('destinations: counts both ways, placed legs, unknowns and missing routes', () => {
  const d = destinations(SIGHTINGS, PLACES);
  assert.deepEqual(d.airports.map((a) => [a.code, a.to, a.from]), [['ZRH', 1, 3], ['LHR', 2, 0], ['JFK', 0, 1], ['XXXX', 1, 0]]);
  assert.deepEqual(d.placed.map((a) => a.label), ['Zurich', 'London', 'New York']);
  assert.deepEqual(d.unknown.map((a) => a.code), ['XXXX']);
  assert.deepEqual(d.legs.map((l) => [l.key, l.n]), [['ZRH LHR', 2], ['JFK ZRH', 1]]);
  assert.equal(d.noRoute, 1);
  const none = destinations(SIGHTINGS, {});
  assert.equal(none.placed.length, 0);
  assert.equal(none.legs.length, 0);
});

test('fit keeps every airport in the box', () => {
  const pts = Object.values(PLACES), at = fit(pts, 340, 220, 24);
  for (const p of pts) {
    const [x, y] = at(p.lat, p.lon);
    assert.ok(x >= 24 - 1e-9 && x <= 316 + 1e-9 && y >= 24 - 1e-9 && y <= 196 + 1e-9, `${x}, ${y}`);
  }
  const [x, y] = fit([PLACES.ZRH], 340, 220)(PLACES.ZRH.lat, PLACES.ZRH.lon);
  assert.deepEqual([Math.round(x), Math.round(y)], [170, 110], 'one airport sits in the middle');
});
