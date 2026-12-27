import { expect, test } from 'bun:test';
import { wrap180 } from '@core/view.js';
import { ACCURACY_MAX, newTrust, trust } from '../find/guidance';
import { elsewhere, motionOf, newMotion, newWatch, report, turn, TUNE, type Motion, type Turn, type Wish } from './motion';
import { FOV, type View } from './camera';

const START: View = { heading: 200, pitch: 23, fov: FOV }, DT = 1000 / 60;
// A phone held by somebody: goes on from the last frame, and gives the largest step of the heading.
function phone(from = START, still = false) {
  const m = newMotion(from);
  let now = 1000;
  const step = (r: Partial<Turn>) => { now += DT; return turn(m, { now, dt: DT, p: 10, heading: 200, rate: 0, ok: true, still, ...r }); };
  const hold = (ms: number, r: Partial<Turn> | ((t: number) => Partial<Turn>)) => {
    let most = 0, v = m.view;
    for (let t = 0; t < ms; t += DT) { const n = step(typeof r === 'function' ? r(t) : r); most = Math.max(most, Math.abs(wrap180(n.heading - v.heading))); v = n; }
    return { view: v, most };
  };
  return { m, step, hold };
}
const near = (a: number, b: number, tol = 0.4) => expect(Math.abs(wrap180(a - b))).toBeLessThan(tol);

test('how high the sky looks for every way of holding the phone', () => {
  for (let p = -90; p <= 90; p += 5) {
    const x = phone();
    x.hold(1500, { p: 10, heading: 120 });
    const { view } = x.hold(3000, { p, heading: 120, rate: 5 });
    near(view.pitch, p <= 0 ? 23 : Math.min(78, Math.max(23, p)));
    near(view.heading, 120);
    expect(x.m.hold).toBe(p >= 75 ? 'up' : p <= -70 ? 'down' : null);
  }
});

test('overhead the heading stands still until the phone is well below, and for a while', () => {
  const x = phone();
  x.hold(1500, { p: 60 });
  x.hold(500, { p: 75, heading: 320 });
  expect(x.m.hold).toBe('up'); near(x.m.view.heading, 200);
  x.hold(2000, { p: 66, heading: 320 });
  expect(x.m.hold).toBe('up'); near(x.m.view.heading, 200);
  x.hold(250, { p: 65, heading: 320 }); x.hold(100, { p: 67, heading: 320 }); x.hold(250, { p: 65, heading: 320 });
  expect(x.m.hold).toBe('up');
  x.hold(100, { p: 65, heading: 320 });
  expect(x.m.hold).toBeNull();
  const { most } = x.hold(3000, { p: 60, heading: 320 });
  near(x.m.view.heading, 320);
  expect(most).toBeLessThanOrEqual((TUNE.CATCH_DPS * DT) / 1000 + 1e-9);
});

test('on a table nothing moves, and it comes back when lifted', () => {
  const x = phone();
  x.hold(1500, { p: 40 });
  const { view } = x.hold(3000, { p: -70, heading: 20 });
  near(view.heading, 200); near(view.pitch, 40);
  x.hold(1000, { p: -61, heading: 20 });
  expect(x.m.hold).toBe('down');
  x.hold(350, { p: -60, heading: 20 });
  expect(x.m.hold).toBeNull();
  x.hold(4000, { p: 5, heading: 20 });
  near(x.m.view.heading, 20); near(x.m.view.pitch, 23);
});
test('already lying on the table: what was shown stays', () => {
  const x = phone();
  expect(x.hold(2000, { p: -88, heading: 20 }).view).toMatchObject({ heading: 200, pitch: 23 });
});

test('across north the short way, both ways round', () => {
  for (const [a, b] of [[350, 10], [10, 350]]) {
    const x = phone({ ...START, heading: a });
    x.hold(1000, { heading: a });
    x.hold(1500, (t) => ({ heading: (a + Math.min(1, t / 1000) * wrap180(b - a) + 360) % 360, rate: 20 }));
    near(x.m.view.heading, b);
    const y = phone({ ...START, heading: a });
    let far = 0;
    y.hold(1000, { heading: a });
    y.hold(1500, () => { far = Math.max(far, Math.abs(wrap180(y.m.view.heading))); return { heading: b, rate: 20 }; });
    expect(far).toBeLessThan(10.5);
    expect(y.m.view.heading).toBeGreaterThanOrEqual(0); expect(y.m.view.heading).toBeLessThan(360);
  }
});

test('raised over the top and down behind: the sky turns round, it never flips', () => {
  const x = phone();
  x.hold(1000, { p: 20 });
  // 60 degrees a second along one great circle: past the zenith the heading is the opposite one.
  const { most } = x.hold(2400, (t) => { const a = 20 + (t / 1000) * 60; return { p: a > 90 ? 180 - a : a, heading: a > 90 ? 20 : 200, rate: 60 }; });
  expect(most).toBeLessThanOrEqual(1.5001);
  expect(x.hold(4000, { p: 20, heading: 20 }).most).toBeLessThanOrEqual(1.5001);
  near(x.m.view.heading, 20);
});

test('rest: a trembling hand moves nothing, a slow turn and a quick one do', () => {
  // As at the railing: 0.02 degrees at 8 Hz turns the phone at about one degree a second.
  const tremor = (size: number, about = 200) => (t: number) => { const w = 2 * Math.PI * 8; return { heading: about + size * Math.sin((w * t) / 1000), rate: Math.abs(size * w * Math.cos((w * t) / 1000)) }; };
  const x = phone();
  x.hold(2000, tremor(0.02));
  expect(x.m.rest).toBe(true);
  const held = x.m.view;
  expect(x.hold(3000, tremor(0.02)).view).toBe(held);           // exactly, the same object
  expect(x.hold(3000, tremor(0.15)).view).toBe(held);           // stronger: back and forth, but nowhere
  x.hold(2000, (t) => ({ heading: 200 + t / 1000, rate: 1 }));  // one degree a second, too slow for the gyro
  expect(x.m.view).not.toBe(held);
  const y = phone();
  y.hold(2000, tremor(0.02));
  y.hold(60, { heading: 200.4, rate: 10 }); expect(y.m.rest).toBe(true);
  y.hold(60, { heading: 200.8, rate: 10 }); expect(y.m.rest).toBe(false);
  // A strong tremor never rests, and hardly shows.
  const z = phone();
  z.hold(2000, tremor(0.3));
  expect(z.m.rest).toBe(false);
  expect(z.hold(1000, tremor(0.3)).most).toBeLessThan(0.06);
});

test('starting and stopping never jumps', () => {
  // Taken over from a view that was dragged and zoomed: from exactly there, in 280 ms, once.
  const from: View = { heading: 350, pitch: 5, fov: 50 }, x = phone(from);
  expect(x.step({ ok: false, heading: 100 })).toBe(from);
  const first = x.step({ heading: 20, p: 40 });
  expect(first).toEqual(from);
  const seen = [first];
  for (let t = 0; t < 320; t += DT) seen.push(x.step({ heading: 20, p: 40 }));
  for (let i = 1; i < seen.length; i++) { const d = wrap180(seen[i].heading - seen[i - 1].heading); expect(d).toBeGreaterThanOrEqual(0); expect(d).toBeLessThan(6); }
  expect(seen.at(-1)!).toMatchObject({ pitch: 40, fov: FOV }); near(seen.at(-1)!.heading, 20);
  // Lost: at once where it is. Back: from there.
  const was = x.m.view;
  expect(x.hold(3000, { ok: false, heading: 200 }).view).toBe(was);
  expect(x.step({ heading: 60, p: 40 })).toEqual(was);
  // Paused and resumed is the same: what was shown is where it starts.
  const y = phone(x.m.view);
  expect(y.step({ heading: 250, p: 10 })).toEqual(x.m.view);
});
test('Reduce Motion: there at once, and nothing in between', () => {
  const x = phone(START, true);
  expect(x.step({ heading: 20, p: 40 })).toEqual({ heading: 20, pitch: 40, fov: FOV });
  x.hold(500, { heading: 20, p: 80 });
  const { most } = x.hold(500, { heading: 200, p: 50 });
  expect(most).toBe(180); near(x.m.view.heading, 200);
});

test('the compass: fairly sure is enough here, not for Find', () => {
  const run = (accuracy: number | null, most: number, o: { north?: boolean; jump?: boolean } = {}) => {
    const t = newTrust();
    let ok = false;
    for (let now = 0; now < 3000; now += DT) ok = trust(t, { now, poseAt: now, north: o.north ?? true, accuracy, heading: o.jump && now > 2900 ? 80 : 10, level: 10, rate: 0, dt: DT }, most);
    return ok;
  };
  for (const level of [20, 35, 50]) expect(run(level, TUNE.COMPASS_DEG)).toBe(true);
  expect(run(35, ACCURACY_MAX)).toBe(false);
  expect(run(50, TUNE.COMPASS_DEG, { north: false })).toBe(false);
  expect(run(50, TUNE.COMPASS_DEG, { jump: true })).toBe(false);
  expect(run(null, TUNE.COMPASS_DEG)).toBe(false);
});
test('what is said about it', () => {
  const w = newWatch();
  expect([report(w, 0, false, NaN), report(w, 7900, false, NaN), report(w, 8000, false, NaN)]).toEqual(['waiting', 'waiting', 'none']);
  const x = newWatch();
  expect([report(x, 0, true, 0), report(x, 100, false, 0), report(x, 2000, false, 0), report(x, 2100, false, 0), report(x, 2200, true, 2200)]).toEqual(['on', 'on', 'on', 'unsure', 'on']);
});

test('when the sensors run, and what the control says', () => {
  const on: Wish = { follow: null, access: 'granted', manual: false, hidden: false, paused: false, aside: false, gaveUp: false }, is = (w: Partial<Wish>) => motionOf({ ...on, ...w });
  for (const follow of [null, true]) expect(is({ follow })).toEqual({ run: true, control: 'pause' });
  expect(is({ follow: false })).toEqual({ run: false, control: 'recentre' });
  // Whatever suspends it stops the sensors.
  for (const w of [{ hidden: true }, { paused: true }, { aside: true }, { manual: true }, { gaveUp: true }, { access: 'denied' }, { access: 'off' }, { access: 'unknown' }, { access: 'checking' }] as Partial<Wish>[]) expect(is(w).run).toBe(false);
  expect([is({ hidden: true }), is({ paused: true }), is({ aside: true }), is({ gaveUp: true }), is({ access: 'denied' }), is({ access: 'unknown', paused: true }), is({ access: 'checking' })].map((x) => x.control)).toEqual(['pause', 'resume', 'resume', 'retry', 'location', 'ask', null]);
});
test('from somewhere else the sky is turned by hand', () => {
  const home = { lat: 46.5, lon: 7.5 }, w = (place: any, fix: any = null, on = false) => ({ place, fix, fast: { on } }) as any, far = { lat: 46.7, lon: 7.5 };
  expect(elsewhere(w({ kind: 'home', why: 'chosen' }, far), home)).toBe(true);
  expect(elsewhere(w({ kind: 'home', why: 'chosen' }, home), home)).toBe(false);
  expect(elsewhere(w({ kind: 'home', why: 'chosen' }), home)).toBe(false);
  expect(elsewhere(w({ kind: 'picked', point: far }), home)).toBe(true);
  expect(elsewhere(w({ kind: 'here', point: far }, far), home)).toBe(false);
  expect(elsewhere(w({ kind: 'here', point: far }, far, true), home)).toBe(true);
});
