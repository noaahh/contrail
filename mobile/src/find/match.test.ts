import { describe, expect, test } from 'bun:test';
import { besideWords, idle, match, newMatcher, within, type Candidate } from './match';

const N = [0, 1, 0], turned = (deg: number) => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180), 0];
const list = (o: Record<string, number>): Candidate[] => Object.entries(o).map(([id, error]) => ({ id, error }));
// Steps of 50 ms from t0 for ms, the last answer.
function hold(m: ReturnType<typeof newMatcher>, t0: number, ms: number, o: Record<string, number>, axis = N) {
  let r = match(m, t0, axis, list(o), 26);
  for (let t = t0 + 50; t <= t0 + ms; t += 50) r = match(m, t, axis, list(o), 26);
  return r;
}
describe('identify', () => {
  test('says nothing until the phone is steady', () => {
    const m = newMatcher();
    for (let t = 0; t < 1000; t += 50) expect(match(m, t, turned(t / 5), list({ a: 2 }), 26).kind).toBe('steady');
    expect(hold(m, 1000, 400, { a: 2 }, turned(200)).kind).toBe('steady');
    expect(match(m, 1500, turned(200), list({ a: 2 }), 26)).toEqual({ kind: 'likely', ids: ['a'] });
  });
  test('likely only within 10 degrees and with the next 8 farther off', () => {
    expect(hold(newMatcher(), 0, 500, { a: 5, b: 14 }).kind).toBe('likely');
    expect(hold(newMatcher(), 0, 500, { a: 5, b: 12 })).toEqual({ kind: 'which', ids: ['a', 'b'] });
    expect(hold(newMatcher(), 0, 500, { a: 11 }).kind).toBe('which');
  });
  test('rows keep their order until another leads by 4 degrees for 600 ms', () => {
    const m = newMatcher();
    expect(hold(m, 0, 500, { a: 5, b: 9 }).ids).toEqual(['a', 'b']);
    expect(hold(m, 550, 1000, { a: 8, b: 6 }).ids).toEqual(['a', 'b']);
    expect(hold(m, 1600, 500, { a: 12, b: 6 }).ids).toEqual(['a', 'b']);
    expect(hold(m, 2150, 150, { a: 12, b: 6 }).ids).toEqual(['b', 'a']);
  });
  test('out of reach and gone', () => {
    const m = newMatcher();
    hold(m, 0, 500, { a: 25 });
    expect(match(m, 600, N, list({ a: 28 }), 26).ids).toEqual(['a']); // a little room at the edge
    expect(hold(m, 650, 500, { a: 40 })).toEqual({ kind: 'none', ids: [] });
    expect(hold(m, 1200, 0, { b: 28 }).kind).toBe('none');
  });
  test('reach: 15 degrees at least, the compass and six, wider while the hills load', () => {
    expect([within(5, false), within(20, false), within(5, true), within(null, false)]).toEqual([15, 26, 25, 26]);
  });
  test('ends after 45 s without a movement', () => {
    const m = newMatcher();
    match(m, 0, N, [], 26); match(m, 30000, turned(10), [], 26); match(m, 60000, turned(11), [], 26);
    expect([idle(m, 74000), idle(m, 75000)]).toEqual([false, true]);
  });
  test('what tells the rows apart', () => {
    const a = { right: -4, up: 6, dist: 20000 }, b = { right: 1, up: -5, dist: 30000 };
    expect(besideWords(a, [b], 'Moving left')).toBe('Higher, moving left');
    expect(besideWords(b, [a], null)).toBe('Lower');
    expect(besideWords({ ...a, right: 9, up: -5 }, [b], null)).toBe('To the right');
    expect(besideWords({ ...a, right: 1, up: -5 }, [b], null)).toBe('Closer');
    expect(besideWords(a, [], 'Moving left')).toBe('Moving left');
  });
});
