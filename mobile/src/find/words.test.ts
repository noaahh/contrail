import { expect, test } from 'bun:test';
import { cueOf, type Feed, type Plane } from '../passes/cue';
import { findPill, findWords, spoken, type Follow } from './words';
import type { Cue } from './guidance';

const T = new Date(2026, 0, 5, 20, 38).getTime();
const base: Plane = {
  id: 'abc123.IBE631.0', hex: 'abc123', name: 'Iberia A319', callsign: 'IBE631', registration: null, type: 'A319', aircraft: null, airline: null, origin: null, destination: null, originCity: null, destinationCity: null,
  now: { bearing: 225, elevation: 40, dist: 9000 }, hidden: null, inView: true, opening: null, closesAt: T + 60000, pass: true, receding: false, turning: false, motion: 'right', fixAt: T, lostAt: null, reason: null,
  altFt: 36000, level: 'FL360', gs: 440, vs: 0, vsKnown: true, manufacturer: null, routeStatus: 'none', progress: null, fit: null, track: 40, source: null, squawk: null, photo: null, metaStatus: 'none',
};
const live: Feed = { state: 'live', at: T };
const say = (o: Partial<Plane>, cue: Cue, follow: Follow = 'phone', feed: Feed = live) => {
  const plane = { ...base, ...o }, said = cueOf(plane, { now: T, feed, hills: 'ready' });
  const w = findWords({ plane, said, cue, follow, now: T });
  return [w.title, w.line, w.back, findPill('Home', plane, said, T)];
};
const ahead = { inView: false, opening: { bearing: 225, elevation: 40, at: T + 221000 }, now: { bearing: 200, elevation: 4, dist: 60000 } };

test('the way there', () => {
  expect(say({}, 'right')).toEqual(['Turn right', 'South west · halfway up', false, 'Home · Iberia A319 · Look now']);
  expect(say({}, 'locked')).toEqual(['Look up here', 'Moving right · halfway up', false, 'Home · Iberia A319 · Look now']);
  expect(say(ahead, 'watch')).toEqual(['Watch here', 'Expected at 20:41 · south west', false, 'Home · Iberia A319 · in 3:41']);
  expect(say({}, 'raise')[0]).toBe('Raise your phone');
});
test('without a compass only words', () => {
  expect(say({}, 'right', 'unsure').slice(0, 2)).toEqual(['Compass uncertain', 'Step away from metal. Face south west.']);
  expect(say({}, 'right', 'off').slice(0, 2)).toEqual(['Compass off', 'Face south west and look halfway up.']);
  expect(say({}, 'none', 'words').slice(0, 2)).toEqual(['Face south west', 'Look about halfway up the sky.']);
  expect(say({ now: { bearing: 10, elevation: 85, dist: 100 } }, 'none', 'words')[0]).toBe('Look almost straight overhead');
});
test('what happened to the plane comes before any direction', () => {
  expect(say({ lostAt: T - 61000 }, 'right')).toEqual(['Lost track of Iberia A319', 'Last seen at 20:36.', true, 'Home · Iberia A319']);
  expect(say({ inView: false, hidden: 'hill' }, 'right').slice(0, 2)).toEqual(['Behind the hills', 'No clear view predicted.']);
  expect(say({}, 'right', 'phone', { state: 'delayed', at: T })[0]).toBe('Updates delayed');
  expect(say({ turning: true }, 'left').slice(0, 2)).toEqual(['Turn left', 'Turning · timing uncertain']);
  expect(say({ inView: false, receding: true }, 'right').slice(0, 1)).toEqual(['That pass has ended.']);
});
test('spoken in fives', () => {
  expect(spoken('right', 31, 4, base)).toBe('Turn right about 30 degrees');
  expect(spoken('down', 3, -13, base)).toBe('Tilt down about 15 degrees');
  expect(spoken('locked', 0, 0, base)).toBe('Look here. Moving right.');
});
