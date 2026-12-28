import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { dayName } from './time.js';
import { daySlice, furthestBack, hourStrip, mostlyFrom, passStory, sightingOf, skyXY, timeline } from './tonight.js';

const MIN = 60000, HOUR = 60 * MIN, NOW = new Date(2026, 11, 11, 1, 30).getTime(); // just after midnight
const midnight = new Date(2026, 11, 11).getTime();
const PASS = { hex: 'abc', at: NOW - 40 * MIN, firstAt: NOW - 43 * MIN, lastAt: NOW - 37 * MIN, callsign: 'SWR12 ', registration: 'HB-JNA',
  type: 'B77W', model: 'Boeing 777-300ER', dist: 2400, elev: 38, maxElev: 41, alt: 3200, bearing: 300, own: true };

test('days: today reaches back across midnight, older days are whole', () => {
  const today = daySlice(0, NOW);
  assert.equal(today.start, NOW - 12 * HOUR);
  assert.equal(today.end, Infinity);
  const y = daySlice(1, NOW);
  assert.equal(y.start, new Date(2026, 11, 10).getTime());
  assert.equal(y.end, midnight);
  assert.equal(daySlice(0, new Date(2026, 11, 11, 20).getTime()).start, midnight);
  assert.equal(dayName(NOW, NOW), 'Today');
  assert.equal(dayName(midnight - MIN, NOW), 'Yesterday');
  assert.match(dayName(midnight - 3 * 24 * HOUR, NOW), /8/);
  assert.equal(furthestBack(midnight - 3 * 24 * HOUR + HOUR, NOW), 3);
  assert.equal(furthestBack(midnight - 90 * 24 * HOUR, NOW), 30);
  assert.equal(furthestBack(null, NOW), 0);
});

test('hour strip counts passes per hour, oldest first', () => {
  const slice = daySlice(0, NOW), strip = hourStrip([PASS, { ...PASS, at: NOW - 10 * MIN }, { ...PASS, at: NOW - 5 * HOUR }], slice, NOW);
  assert.equal(strip.length, 13);
  assert.equal(strip.at(-1).start, new Date(2026, 11, 11, 1).getTime());
  assert.equal(strip.at(-1).n, 1);
  assert.equal(strip.at(-2).n, 1);
  assert.equal(strip.reduce((s, h) => s + h.n, 0), 3);
});

test('a sighting is a logbook entry during that pass, not just the same aircraft', () => {
  assert.ok(sightingOf(PASS, [{ hex: 'abc', at: NOW - 38 * MIN }]));
  assert.equal(sightingOf(PASS, [{ hex: 'abc', at: NOW - 3 * HOUR }]), null);
  assert.equal(sightingOf(PASS, [{ hex: 'xyz', at: PASS.at }]), null);
  assert.equal(sightingOf(PASS, [{ hex: 'abc' }]), null);
  const later = { ...PASS, at: NOW, firstAt: NOW - 2 * MIN, lastAt: NOW + 2 * MIN };
  const rows = timeline({ history: [later, PASS], log: [{ hex: 'abc', at: NOW - 39 * MIN }] }).passed;
  assert.deepEqual(rows.map((r) => r.sighted), [false, true]);
  assert.equal(rows[1].note, 'spotted');
  assert.equal(rows[0].note, null);
});

test('a recorded pass told back', () => {
  const s = passStory(PASS, [], NOW);
  const T = '\\d\\d:\\d\\d(?: [AP]M)?'; // as the locale writes times
  assert.match(s.when, new RegExp(`^Today at ${T}$`));
  assert.match(s.closest, new RegExp(`^Closest at ${T}, 2\\.4 km to your north west, about halfway up the sky, flying at 3,200 m \\(10,500 ft\\)\\. At its highest it stood 41° up\\. It was near you from ${T} to ${T}\\.$`));
  assert.equal(s.heard, 'Heard by your own receiver.');
  assert.equal(s.seen, 'Recorded by the server. You did not mark it as spotted.');
  assert.deepEqual(s.facts, ['HB-JNA', 'SWR12', 'Boeing 777-300ER']);
  assert.equal(passStory(PASS, [{ hex: 'abc', at: NOW - 3 * HOUR }], NOW).seen, 'You have spotted this aircraft before, but not on this pass.');
  assert.match(passStory(PASS, [{ hex: 'abc', at: NOW - 39 * MIN }], NOW).seen, new RegExp(`^You spotted it at ${T}\\.$`));
  assert.match(passStory({ ...PASS, dist: 400, elev: 80, maxElev: 80, own: false }, [], NOW).closest, /right above you, 80° up/);
  for (const t of Object.values(s)) if (typeof t === 'string') assert.doesNotMatch(t, /[—;]/);
});

test('sky map places north up, east right, zenith in the middle', () => {
  const near = (p, x, y) => assert.ok(Math.abs(p.x - x) < 1e-9 && Math.abs(p.y - y) < 1e-9, JSON.stringify(p));
  near(skyXY(0, 0, 100), 0, -100);
  near(skyXY(90, 0, 100), 100, 0);
  near(skyXY(180, 45, 100), 0, 50);
  near(skyXY(123, 90, 100), 0, 0);
  near(skyXY(270, -5, 100), -100, 0); // below the horizon stays on the edge
  assert.equal(mostlyFrom([{ bearing: 300 }, { bearing: 310 }, { bearing: 90 }]), 'north west');
  assert.equal(mostlyFrom([]), null);
});

test('one mark belongs to the nearest compatible visit, including in the detail view', () => {
  const at = PASS.at;
  const history = [8, 1, 0].map((n) => ({ ...PASS, at: at + n * MIN, firstAt: null, lastAt: null }));
  history[1].callsign = 'SWR99';
  const log = [{ hex: 'ABC', at: at + MIN, callsign: 'SWR12' }];
  const rows = timeline({ history, log }).passed;
  assert.deepEqual(rows.map((r) => r.sighted), [false, false, true]);
  assert.equal(passStory(rows[0].pass, log, NOW, rows[0].sighting).sighted, false);
});

test('upcoming points to the clear window when the closest point is hidden', () => {
  const p = { ...PASS, t: 100, window: { bearing: 140, elevation: 45, best: 72 } };
  const [row] = timeline({ passes: [p] }).coming;
  assert.equal(row.where, 'South east, halfway up');
  assert.equal(row.when, '1:12');
});
