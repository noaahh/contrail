import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { collection, isRare, often, weekLine } from './collection.js';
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
  assert.deepEqual(c.counts, { planes: 5, types: 3, airlines: 4 });
  assert.deepEqual(c.types.map((t) => [t.family, t.n]), [['Airbus A320 family', 2], ['Airbus A220', 1], ['Airbus A380', 1]]);
  assert.deepEqual(c.firsts.map((t) => t.family), ['Airbus A220', 'Airbus A320 family', 'Airbus A380']);
  assert.deepEqual(c.rare.map((t) => t.family), ['Airbus A380']);
  assert.deepEqual(c.toCatch, [
    { family: 'Boeing 787', n: 25, note: 'passes most days' },
    { family: 'Airbus A350', n: 12, note: 'passes a few times a week' },
    { family: 'Pilatus PC-24', n: 3, note: 'passes now and then' },
  ]);
  const empty = collection([], null, NOW);
  assert.deepEqual(empty.counts, { planes: 0, types: 0, airlines: 0 });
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
  const t = timeline({ passes, history, seen: new Set(['a']), stats: STATS });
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
