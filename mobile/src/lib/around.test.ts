import { expect, test } from 'bun:test';
import { eveningLight } from '@core/sky-conditions.js';
import type { Plane } from '../passes/cue';
import { around, bars, firstOf, goneOf, lineOf, marksOf, noticeOf, quietRows, reasonOf, rowsFor, step, sunRow, timeOf, type Light } from './around';
import { groupsOf } from './strip';

const T = new Date(2026, 5, 18, 21, 26).getTime(), MIN = 60000;
const plane = (id: string, o: Partial<Plane> = {}) => ({ id, name: id, now: { bearing: 100, elevation: 20, dist: 9000 }, motion: null, reason: null, opening: null, closesAt: null, inView: false, turning: false, pass: true, ...o }) as Plane;
const soon = (id: string, min: number, o: Partial<Plane> = {}) => plane(id, { opening: { at: T + min * MIN, bearing: 225, elevation: 40 }, closesAt: T + (min + 4) * MIN, ...o });
const sky = (passes: Plane[], others: Plane[] = [], unclear: Plane[] = []) => ({ passes, others, unclear }), sure = { now: T, hills: 'ready', fast: false } as const;

test('exact within five minutes, about after that, in words as well', () => {
  expect(timeOf(T + 3 * MIN, T)).toMatchObject({ time: '21:29', rough: false, wait: 'in 3:00', said: 'at 21:29' });
  expect(timeOf(T + 8.3 * MIN, T)).toMatchObject({ time: '~8 min', rough: true, wait: 'in about 8 min', said: 'in about 8 minutes', at: T + 8 * MIN });
});
test('only passes with a time are on the strip; turns and doubts lead the rest', () => {
  const up = plane('up', { inView: true, motion: 'right', closesAt: T + 3 * MIN }), a = around(sky([soon('b', 8), soon('a', 3, { reason: 'High in the evening light' }), soon('turn', 5, { turning: true }), up], [plane('cessna', { inView: true, pass: false, motion: 'left' })], [plane('dim')]), sure);
  expect(a.timed.map((t) => [t.plane.id, t.time])).toEqual([['up', 'Now'], ['a', '21:29'], ['b', '~8 min']]);
  expect(a.also.map((x) => [x.plane.id, x.line])).toEqual([['turn', 'Turning · timing uncertain'], ['dim', 'No clear view predicted.'], ['cessna', 'East · moving left']]);
  expect([a.unsure, firstOf(a.timed), firstOf(a.timed.slice(2))]).toEqual([2, 'a', 'b']);
  expect(a.timed.map(lineOf)).toEqual(['East · moving right', 'South west · halfway up', 'South west · halfway up']);
  expect(a.timed.map((t) => reasonOf(t, T))).toEqual(['In sight for another 3 minutes', 'High in the evening light', 'In sight for 4 minutes']);
});
test('no times without the hills or while moving quickly, but every plane you can see', () => {
  const s = sky([soon('a', 3), plane('up', { inView: true })], [], [plane('dim')]);
  for (const o of [{ ...sure, hills: 'loading' }, { ...sure, hills: 'flat' }, { ...sure, fast: true }] as const) {
    const a = around(s, o);
    expect([a.timed.length, a.unsure, a.also.map((x) => x.plane.id)]).toEqual([0, 0, ['up']]);
  }
  expect(around(s, { ...sure, hills: 'none' }).timed.length).toBe(2);
});
test('a circle of three: its members follow the card, then the others', () => {
  const { timed } = around(sky([soon('d', 2), soon('a', 4.2), soon('b', 4.5), soon('c', 4.9), soon('e', 14)]), sure), groups = groupsOf(marksOf(timed), T, 393), g = groups.find((x) => x.ids.includes('b'))!;
  expect(rowsFor(timed, 'b', g.ids).map((t) => t.plane.id)).toEqual([...g.ids.filter((i) => i !== 'b'), ...['d', 'e'].filter((i) => !g.ids.includes(i))]);
  expect(rowsFor(timed, null, []).length).toBe(5);
  const ids: (string | null)[] = timed.map((t) => t.plane.id);
  expect([...([[null, 1], ['d', 1], ['d', -1], ['e', 1]] as const).map(([id, by]) => step(ids as string[], id, by)), step([], null, 1)] as (string | null)[]).toEqual(['d', 'a', 'd', 'e', null]);
});
test('what is wrong, most important first', () => {
  const of = (o: object) => noticeOf({ feed: { state: 'live', at: T }, hills: 'ready', busy: false, fast: false, ...o } as any)!;
  expect(of({})).toBeNull();
  expect(of({ feed: { state: 'starting', slow: true } })).toEqual({ title: 'Checking the sky…', retry: true });
  expect(of({ feed: { state: 'delayed', at: T }, fast: true }).title).toBe('Updates delayed · 21:26');
  expect(of({ feed: { state: 'offline', at: T } })).toEqual({ title: 'Offline · last update 21:26', retry: true });
  expect(of({ feed: { state: 'offline', at: null } }).title).toBe('Connect to load your sky.');
  expect([of({ hills: 'loading' }).retry, of({ hills: 'flat' }).retry, of({ fast: true, hills: 'loading' }).title]).toEqual([undefined, true, 'Moving quickly · positions are approximate']);
});
test('the light through an evening, and its bars', () => {
  const l: Light = { sunset: T + 3 * MIN, line: 'x', rows: [[2, 13], [5, 19], [8, 24], [11, 28]].map(([km, m]) => ({ heightM: km * 1000, until: T + m * MIN })) };
  expect([sunRow(l, T - 60 * MIN, true), sunRow(l, T, true), sunRow(l, T, false), sunRow(l, T + 5 * MIN, false), sunRow(l, T + 40 * MIN, false)]).toEqual(['Sunset 21:29 · See tonight’s light', 'Sunlit at 11 km until 21:54', 'Sunset 21:29 · sunlit at 11 km until 21:54', 'Sunlit at 11 km until 21:54', 'Planes are in shadow · Light & sky']);
  expect(quietRows(l, T + 20 * MIN)).toEqual(['11 km up · sunlit until 21:54']);
  expect(bars(l, T + 14 * MIN).map((b) => [b.km, b.until, Math.round(b.part * 100), b.over])).toEqual([['2 km', 'Already in shadow', 40, true], ['5 km', '21:45', 64, false], ['8 km', '21:50', 84, false], ['11 km', '21:54', 100, false]]);
  const north = eveningLight(Date.UTC(2026, 5, 20, 12), 70, 20, String) as Light;
  expect([bars(north, T), sunRow(north, T, false)]).toEqual([[], north.line]);
  expect(bars({ ...l, rows: [{ heightM: 11000, until: null }] }, T)[0]).toMatchObject({ until: 'Sunlit all night', part: 1, over: false });
});
test('the card of a plane that has no time any more tells why', () => {
  const p = soon('a', 3);
  expect(goneOf(p, true, T).line).toBe('No clear view predicted.');
  expect(goneOf({ ...p, turning: true }, true, T).line).toBe('Turning · timing uncertain');
  expect(goneOf({ ...p, lostAt: T }, false, T + MIN)).toEqual({ name: 'Lost track of a', line: 'Last seen at 21:26.' });
  expect(goneOf(p, false, T + 9 * MIN).line).toBe('That pass has ended.');
});
test('a plane that comes into sight low passes overhead later, one already up there is overhead', () => {
  const at = (elevation: number) => reasonOf({ plane: plane('a', { inView: true, reason: 'Almost straight overhead', now: { bearing: 90, elevation, dist: 9000 } as Plane['now'] }), live: true } as any, T);
  expect([at(15), at(89)]).toEqual(['Passes almost straight overhead', 'Almost straight overhead']);
});
