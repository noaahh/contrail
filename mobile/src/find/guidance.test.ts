import { expect, test } from 'bun:test';
import { guide, newGuide, newTrust, trust, type Look, type Reading, type Tap } from './guidance';

const base: Look = { now: 0, ok: true, pitch: 20, aim: 'live', canLock: true, rough: false, error: 60, right: 60, up: 5, height: 30 };
const STEP = 1000 / 60;
// Runs frames from the state's time on, collecting taps as [ms, kind].
function run() {
  const g = newGuide();
  let now = 0;
  const taps: [number, Tap][] = [];
  const go = (ms: number, look: Partial<Look>) => {
    let said = guide(g, { ...base, ...look, now });
    for (const end = now + ms; now < end; now += STEP) {
      said = guide(g, { ...base, ...look, now });
      if (said.tap) taps.push([now, said.tap]);
    }
    return said;
  };
  go(350, {}); taps.length = 0; // raise it first
  return { g, go, taps, now: () => now, skip: (ms: number) => { now += ms; } };
}
const gaps = (taps: [number, Tap][]) => taps.slice(1).map(([t], i) => t - taps[i][0]);

test('nothing until the phone is raised, and it stops when lowered', () => {
  const g = newGuide(), at = (now: number, pitch: number) => guide(g, { ...base, now, pitch }).cue;
  expect(at(0, -80)).toBe('raise'); expect(at(100, -10)).toBe('raise'); expect(at(300, -10)).toBe('raise');
  expect(at(401, -10)).toBe('right');
  expect(at(500, -25)).toBe('right'); // between the two limits it stays on
  expect(at(600, -31)).toBe('raise');
  expect(at(700, -20)).toBe('raise');
});

test('the taps come at the spacing of their band', () => {
  for (const [error, ms] of [[120, 1600], [60, 1100], [30, 700], [20, 440], [12, 260]] as const) {
    const r = run();
    r.go(300, { error }); r.taps.length = 0;
    r.go(9000, { error });
    expect(r.taps.length).toBeGreaterThan(4);
    for (const g of gaps(r.taps)) expect(Math.abs(g - ms)).toBeLessThan(18);
    expect(r.taps.every(([, k]) => k === 'light')).toBe(true);
  }
});

test('a band changes only 2 degrees past its edge', () => {
  const r = run();
  r.go(1000, { error: 44 }); expect(r.g.band).toBe(2);
  r.go(1000, { error: 46.5 }); expect(r.g.band).toBe(2);
  r.go(1000, { error: 47.5 }); expect(r.g.band).toBe(1);
  r.go(1000, { error: 45.5 }); expect(r.g.band).toBe(1);
  r.go(1000, { error: 44.5 }); expect(r.g.band).toBe(2);
});

test('coming closer brings the next tap forward, and one missed is not made up for', () => {
  const r = run();
  r.go(300, { error: 120 }); r.taps.length = 0;
  const t = r.now();
  r.go(600, { error: 12 });
  expect(r.taps.length).toBeGreaterThan(0); expect(r.taps[0][0] - t).toBeLessThan(420);
  r.go(1000, { error: 60 }); r.taps.length = 0;
  r.skip(4000); // the app hung: four beats went by
  r.go(1000, { error: 60 });
  expect(r.taps.length).toBeLessThanOrEqual(1);
});

test('held on target: one medium, one light, then quiet, and only again after leaving', () => {
  const r = run();
  r.go(1000, { error: 30 }); r.taps.length = 0;
  let said = r.go(300, { error: 5 });
  expect(said.cue).not.toBe('locked');
  said = r.go(3000, { error: 5 });
  expect(said.cue).toBe('locked');
  const last = r.taps.slice(-2);
  expect(last.map((x) => x[1])).toEqual(['medium', 'light']);
  expect(Math.abs(last[1][0] - last[0][0] - 140)).toBeLessThan(18);
  r.taps.length = 0;
  expect(r.go(300, { error: 22 }).cue).toBe('locked'); // not away for long enough
  expect(r.go(2000, { error: 14 }).cue).toBe('locked');
  expect(r.taps).toEqual([]);
  expect(r.go(700, { error: 30 }).cue).toBe('right');
  r.go(900, { error: 3 });
  expect(r.taps.some(([, k]) => k === 'medium')).toBe(true);
});

test('two confirmations are at least 2 s apart', () => {
  const r = run();
  r.go(700, { error: 3 }); r.go(700, { error: 40 }); r.go(700, { error: 3 });
  expect(r.g.locked).toBe(true);
  expect(r.taps.filter(([, k]) => k === 'medium').length).toBe(1);
});

test('losing the compass or the target cancels what was coming', () => {
  for (const gone of [{ ok: false }, { aim: null }] as Partial<Look>[]) {
    const r = run();
    r.go(460, { error: 3 });
    while (r.g.second == null) r.go(STEP, { error: 3 });
    r.taps.length = 0;
    r.go(1000, { error: 3, ...gone });
    expect(r.taps).toEqual([]);
    expect(r.g.locked).toBe(false);
  }
});

test('an opening ahead: taps up to 15 degrees, then watch, never the double tap', () => {
  const r = run();
  r.go(2000, { aim: 'opening', canLock: false, error: 40 });
  expect(r.taps.length).toBeGreaterThan(1);
  r.go(400, { aim: 'opening', canLock: false, error: 3 }); r.taps.length = 0;
  expect(r.go(3000, { aim: 'opening', canLock: false, error: 3 }).cue).toBe('watch');
  expect(r.taps).toEqual([]);
  expect(r.go(600, { error: 3 }).cue).toBe('locked'); // it opened while you were watching
});

test('no taps for a rough estimate, no lock without a verified view', () => {
  const r = run();
  r.go(3000, { rough: true, aim: 'opening', canLock: false });
  expect(r.taps).toEqual([]);
  expect(r.go(2000, { canLock: false, error: 2 }).cue).not.toBe('locked');
  expect(r.taps.some(([, k]) => k === 'medium')).toBe(false);
});

test('words follow the larger error and keep to it', () => {
  const r = run();
  expect(r.go(50, { right: -20, up: 5 }).cue).toBe('left');
  expect(r.go(50, { right: -20, up: 23 }).cue).toBe('left');
  expect(r.go(50, { right: -20, up: 25 }).cue).toBe('up');
  expect(r.go(50, { right: -20, up: -18 }).cue).toBe('down');
  expect(r.go(50, { right: 23, up: -18 }).cue).toBe('right');
  expect(r.go(50, { right: 60, up: 20, height: 80 }).cue).toBe('up');
});

test('exactly behind you it says right until that is decided', () => {
  const r = run();
  r.go(50, { right: 20 });
  expect(r.go(50, { right: 179, error: 179 }).cue).toBe('right');
  expect(r.go(50, { right: -179, error: 179 }).cue).toBe('right');
  expect(r.go(50, { right: -170, error: 170 }).cue).toBe('left');
  expect(r.go(50, { right: 179, error: 179 }).cue).toBe('left');
});

const reading: Reading = { now: 0, poseAt: 0, north: true, accuracy: 8, heading: 100, level: 20, rate: 0, dt: STEP };
function compass() {
  const s = newTrust();
  let now = 0, ok = false;
  return { s, go: (ms: number, r: Partial<Reading> | ((t: number) => Partial<Reading>)) => {
    for (const end = now + ms; now < end; now += STEP) ok = trust(s, { ...reading, now, poseAt: now, ...(typeof r === 'function' ? r(now) : r) });
    return ok;
  } };
}

test('the compass counts at once, and after a doubt only when steady for two seconds', () => {
  const c = compass();
  expect(c.go(500, { accuracy: null })).toBe(false); // it has just been switched on
  expect(c.go(200, {})).toBe(true);
  for (const bad of [{ accuracy: 21 }, { accuracy: null }, { accuracy: -1 }, { north: false }, { poseAt: -1e6 }] as Partial<Reading>[]) {
    expect(c.go(20, bad)).toBe(false);
    expect(c.go(1500, {})).toBe(false);
    expect(c.go(700, {})).toBe(true);
  }
});

test('a heading that jumps without the phone turning is not believed; a fast turn is', () => {
  const c = compass();
  c.go(2100, {});
  expect(c.go(20, { heading: 130 })).toBe(false);
  expect(c.go(2100, { heading: 130 })).toBe(true);
  let h = 130;
  expect(c.go(1000, () => ({ heading: (h += 200 * STEP / 1000) % 360, rate: 200 }))).toBe(true);
  const n = compass();
  n.go(2100, { heading: 359 });
  expect(n.go(200, { heading: 1 })).toBe(true); // across north is no jump
});
