import { expect, test } from 'bun:test';
import { chooseHere, chooseHome, choosePoint, label, newWhere, onFix, onTime, pointing, pointOf, quick, seenPlace, showHere, useAnyway, walking, type Fix, type Where } from './place';

const home = { lat: 46.5, lon: 7.5 };
const fix = (m: number, at: number, more: Partial<Fix> = {}): Fix => ({ lat: 46.5 + m / 111195, lon: 7.5, accuracy: 10, at, ...more });
const feed = (w: Where, list: Fix[]) => list.reduce((s, f) => onFix(s, f, home, f.at), w);
const start = () => newWhere('auto', 0, true);

test('leaving and coming back, as in the design: home through the first 165 m, here from 170 until 95', () => {
  let w = start();
  const seen = [95, 115, 145, 165, 170, 125, 95].map((m, i) => (w = onFix(w, fix(m, i * 4000), home, i * 4000)).place.kind);
  expect(seen).toEqual(['home', 'home', 'home', 'home', 'here', 'here', 'home']);
  expect(pointOf(w.place)).toBeNull(); // home is the station itself, not the fix near it
});
test('one stray fix does not leave home, and in the band without a history it is here', () => {
  expect(feed(start(), [fix(20, 0), fix(300, 4000), fix(20, 8000), fix(300, 12000)]).place.kind).toBe('home');
  expect(feed(start(), [fix(20, 0), fix(300, 4000), fix(300, 5000)]).place.kind).toBe('home');
  expect(feed(start(), [fix(130, 0)]).place.kind).toBe('here');
});
test('stale, broken and vague fixes change nothing', () => {
  const w = start();
  expect(onFix(w, fix(500, 0), home, 16000)).toBe(w);
  expect(onFix(w, fix(500, 0, { accuracy: -1 }), home, 0)).toBe(w);
  expect(onFix(w, fix(NaN, 0), home, 0)).toBe(w);
  const at = feed(w, [fix(20, 0)]);
  expect(feed(at, [fix(900, 4000, { accuracy: 700 }), fix(900, 9000, { accuracy: 700 })]).place).toBe(at.place);
});
test('a vague position waits to be accepted, and gives way to a good one', () => {
  for (const f of [fix(4000, 0, { accuracy: 1200 }), fix(150, 0, { accuracy: 150 }), fix(4000, 0, { reduced: true })]) {
    const w = feed(start(), [f]);
    expect(w.place.kind).toBe('finding'); expect(w.unsure).toBe(f); expect(pointOf(w.place)).toBeNull();
    const used = useAnyway(w, home);
    expect(used.place).toMatchObject({ kind: 'here', approximate: true }); expect(pointing(used, home)).toBe('no');
    expect(feed(used, [fix(4000, 6000)]).place).toMatchObject({ kind: 'here', approximate: false });
  }
  expect(useAnyway(feed(start(), [fix(50, 0, { accuracy: 1200 })]), home).place).toMatchObject({ kind: 'home', approximate: true });
  expect(feed(start(), [fix(4000, 0, { accuracy: 150 })]).place).toMatchObject({ kind: 'here', approximate: true });
});
test('without a fix home is shown after 8 s, and does not move under a finger', () => {
  let w = onTime(start(), 7900);
  expect(w.place.kind).toBe('finding');
  w = onTime(w, 8000);
  expect(w.place).toMatchObject({ kind: 'home', why: 'fallback' });
  const held = onFix(w, fix(3000, 9000), home, 9000, true);
  expect(held.place.kind).toBe('home'); expect(held.offer).not.toBeNull();
  expect(showHere(held).place.kind).toBe('here');
  expect(onFix(w, fix(3000, 9000), home, 9000).place.kind).toBe('here');
  expect(newWhere('auto', 0, false).place).toMatchObject({ kind: 'home', why: 'off' });
});
test('a walk moves in steps of 25 m and 5 s', () => {
  const a = feed(start(), [fix(1000, 0)]);
  expect(feed(a, [fix(1020, 6000)]).place).toBe(a.place);
  expect(feed(a, [fix(1040, 4000)]).place).toBe(a.place);
  expect(feed(a, [fix(1040, 6000, { accuracy: 60 })]).place).toBe(a.place);
  expect(feed(a, [fix(1040, 6000)]).place).not.toBe(a.place);
  expect(walking(a)).toBe(false);
  expect(walking(feed(a, [fix(1030, 6000)]))).toBe(true);
});
test('moving fast stops the pointing until it has been slow for a while', () => {
  let w = start();
  for (let t = 0; t <= 12000; t += 2000) w = feed(w, [fix(1000 + t * 0.02, t, { speed: 20 })]);
  expect(w.fast.on).toBe(true); expect(pointing(w, home)).toBe('no');
  for (let t = 14000; t <= 22000; t += 2000) w = feed(w, [fix(1240, t, { speed: 1 })]);
  expect(w.fast.on).toBe(true);
  expect(feed(w, [fix(1240, 24000, { speed: 0 })]).fast.on).toBe(false);
});
test('a chosen place holds until you ask for the phone again', () => {
  const w = feed(chooseHome(start()), [fix(5000, 0)]);
  expect(w.place.kind).toBe('home'); expect(label(w, home).text).toBe('Home · fixed'); expect(pointing(w, home)).toBe('no');
  expect(pointing(chooseHome(start()), home)).toBe('ask');
  const p = feed(choosePoint(start(), { lat: 47, lon: 8 }), [fix(10, 0)]);
  expect(p.place.kind).toBe('picked'); expect(pointing(p, home)).toBe('no');
  expect(chooseHere(p, home, 1000, true).place).toMatchObject({ kind: 'home', why: 'fix' });
  expect(label(feed(start(), [fix(2400, 0)]), home).text).toBe('Here · 2.4 km from home');
  expect(label(feed(start(), [fix(960, 0)]), home).text).toBe('Here · 1.0 km from home');
});
test('a sighting keeps where you were only when that is known', () => {
  expect(seenPlace(feed(start(), [fix(20, 0)]), home, 9000)).toEqual({ kind: 'home' });
  expect(seenPlace(feed(start(), [fix(2412.3, 0)]), home, 9000)).toEqual({ kind: 'away', lat: 46.522, lon: 7.5 });
  expect(seenPlace(feed(start(), [fix(2400, 0)]), home, 16000)).toBeNull();
  expect(seenPlace({ ...feed(start(), [fix(2400, 0)]), held: 15000 }, home, 16000)).toBeDefined();
  expect(seenPlace(feed(start(), [fix(2400, 0, { accuracy: 150 })]), home, 0)).toBeNull();
  expect(seenPlace(choosePoint(feed(start(), [fix(20, 0)]), { lat: 47, lon: 8 }), home, 0)).toBeNull();
  expect(seenPlace(chooseHome(start()), home, 0)).toBeNull();
  expect(seenPlace(feed(chooseHome(start()), [fix(5000, 0)]), home, 0)).toBeNull();
});

test('moving quickly is about Here, comes before every other reason and ends after 10 s of slow fixes', () => {
  const home = { lat: 45, lon: 6 }, T = 1e12, fix = (at: number, speed: number) => ({ lat: 45.1 + at / 5000, lon: 6, accuracy: 20, at: T + at * 1000, speed });
  let w = newWhere('auto', T, true);
  const go = (at: number, speed: number) => { w = onFix(w, fix(at, speed), home, T + at * 1000); return quick(w); };
  expect([go(0, 12), go(5, 12), go(10, 12)]).toEqual([false, false, true]);
  expect(pointing(w, home)).toBe('no'); // which alone would offer "Use my location"
  expect([quick(chooseHome(w)), quick(choosePoint(w, { lat: 45.2, lon: 6 }))]).toEqual([false, false]);
  expect([go(20, 6), go(30, 3), go(35, 3), go(40, 3)]).toEqual([true, true, true, false]);
  expect(pointing(w, home)).toBe('yes');
});
