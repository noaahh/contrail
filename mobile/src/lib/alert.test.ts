import { expect, test } from 'bun:test';
import { sightingOf, spottedIn } from '@core/sightings.js';
import { createAlerts, linkOf, readPass, type HomePass } from './alert';
import { chooseHere, chooseHome, newWhere, onFix, type Fix, type Where } from './place';

const HOME = { lat: 46.5, lon: 7.5 }, T = 1e12, PASS = { id: 'p1', hex: 'aa', name: 'Iberia A319', callsign: 'IBE631', startAt: T + 200000, bestAt: T + 300000, endAt: T + 400000 };
const at = (lat: number, more = {}): Fix => ({ lat, lon: 7.5, accuracy: 8, at: T, speed: 0, ...more });
function world({ fix = at(46.5) as Fix | null, granted = true, read = async (_: string): Promise<any> => PASS, plane = true, feed = 'live' } = {}) {
  let t = T, w: Where = newWhere('auto', T, granted), ask = granted, live = plane;
  if (fix && granted) w = onFix(w, fix, HOME, T);
  const calls: string[] = [], reads: string[] = [];
  const x = () => ({ id: 'aa.IBE631.abcdefg', hex: 'aa', callsign: 'IBE631', lostAt: null, inView: false, opening: { at: T + 200000, bearing: 0, elevation: 0 } }) as any;
  const a = createAlerts({
    api: { readAlert: (id) => { reads.push(id); return read(id); } }, home: HOME, now: () => t,
    engine: { get: () => ({ feed: { state: feed, at: t } as any, seen: true, at: { atHome: w.place.kind === 'home' } }), match: () => (live ? x() : null), resolve: (id) => (live && id.startsWith('aa.') ? x().id : null), subscribe: () => () => {} },
    location: {
      get: () => ({ where: w, access: { status: ask ? 'granted' : 'denied' } }),
      useMine: async () => { calls.push('ask'); if (ask) w = chooseHere(w, HOME, t, true); return { status: ask ? 'granted' : 'denied' }; },
      useHome: () => { calls.push('home'); w = chooseHome(w); }, atHome: () => { calls.push('atHome'); w = { ...chooseHome(w), place: { kind: 'home', why: 'fix', approximate: false } }; }, restore: (b) => { calls.push('restore'); w = b; },
    },
  });
  return { a, calls, reads, where: () => w, later: (ms: number) => { t += ms; a.step(); }, vanish: () => { live = false; } };
}
const state = (o: ReturnType<typeof world>) => o.a.get()?.state;

test('only a find link with a proper id leads anywhere', () => {
  expect(['contrail://find?pass=Ab_1-z', 'contrail://find/?x=1&pass=a', 'exp://192.0.2.1:8081/--/find?pass=a', 'contrail://find?pass=a0f1b2.IBE631.kx1abc'].map(linkOf)).toEqual(['Ab_1-z', 'a', 'a', 'a0f1b2.IBE631.kx1abc']);
  expect(['contrail://find', 'contrail://find?pass=', 'contrail://find?pass=..%2Fconfig', 'contrail://find?pass=a%', `contrail://find?pass=${'a'.repeat(65)}`, 'contrail://find?pass=a/b'].map(linkOf)).toEqual([null, null, null, null, null, null]);
  expect([null, 'contrail://', 'contrail://expo-development-client/?url=x', 'https://find?pass=a', 'contrail://findings?pass=a'].map(linkOf)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  expect([readPass(null), readPass({ hex: 'aa', startAt: 1, bestAt: 2 }), readPass({ hex: 'AA', startAt: 1, bestAt: 2, endAt: 3 })?.hex]).toEqual([null, null, 'aa']);
  const full = readPass({ ...PASS, registration: 'EC-TST', type: 'A319', airline: 'Iberia', origin: 'MAD', destination: 'ZRH', originCity: 'Madrid', destinationCity: 'Zurich' })!;
  expect(sightingOf(full, full.bestAt, 's1')).toMatchObject({ registration: 'EC-TST', type: 'A319', airline: 'Iberia', origin: 'MAD', destination: 'ZRH', originCity: 'Madrid', destinationCity: 'Zurich' });
  expect(spottedIn([sightingOf(full, full.startAt, 's1')], full, full.bestAt)).toMatchObject({ id: 's1' });
});
test('verified at home: straight to Find, with nothing changed or asked', async () => {
  const o = world();
  await o.a.open('p1');
  expect(state(o)).toBe('looking');
  o.a.step();
  expect(o.a.get()).toMatchObject({ state: 'found', find: true });
  expect(o.calls).toEqual([]);
});
test('away: asked first, never steered from home, and the place comes back', async () => {
  const o = world({ fix: at(46.8) }), was = o.where().place;
  await o.a.open('p1');
  expect(state(o)).toBe('ask');
  o.a.showHome();
  expect(o.a.get()).toMatchObject({ state: 'preview', found: true });
  expect(o.where().place).toMatchObject({ kind: 'home', why: 'chosen' });
  o.a.done();
  expect([o.a.get(), o.where().place]).toEqual([null, was]);
  await o.a.open('p1');
  await o.a.checkHere(); o.a.step();
  expect(o.a.get()).toMatchObject({ state: 'found', find: false });
});
test('not here, not findable, too fast', async () => {
  const gone = world({ fix: at(46.8), plane: false });
  await gone.a.open('p1'); await gone.a.checkHere();
  gone.later(19000); expect(state(gone)).toBe('looking');
  gone.later(2000); expect(state(gone)).toBe('absent');
  const off = world({ fix: at(46.8), plane: false, feed: 'offline' });
  await off.a.open('p1'); await off.a.checkHere(); off.later(21000);
  expect(state(off)).toBe('offline');
  const no = world({ granted: false });
  await no.a.open('p1');
  expect([state(no), no.calls]).toEqual(['ask', []]);
  await no.a.checkHere();
  expect(state(no)).toBe('nowhere');
  no.a.imHome(); no.a.step();
  expect(no.a.get()).toMatchObject({ state: 'found', find: true });
  const quick = world({ fix: null });
  let w = quick.where();
  for (let i = 0; i < 13; i++) w = onFix(w, at(46.8 + i / 5000, { at: T - 13000 + i * 1000, speed: 20 }), HOME, T);
  Object.assign(quick.where(), w);
  await quick.a.open('p1');
  expect(state(quick)).toBe('ask');
  await quick.a.checkHere(); quick.a.step();
  expect(quick.calls).toEqual([]);
  expect(quick.a.get()).toMatchObject({ state: 'found', find: false });
});
test('over, unknown, unreachable', async () => {
  const is = async (read: (id: string) => Promise<any>, id: string | null = 'p1') => { const o = world({ read }); await o.a.open(id); return [state(o), o.reads.length]; };
  expect(await is(async () => ({ ...PASS, endAt: T - 1 }))).toEqual(['ended', 1]);
  expect(await is(async () => { throw Object.assign(new Error('x'), { status: 404 }); })).toEqual(['other', 1]);
  expect(await is(async () => { throw new Error('x'); })).toEqual(['offline', 1]);
  expect(await is(async () => PASS, null)).toEqual(['over', 0]);
  expect(await is(async () => PASS, 'aa.IBE631.abcdefg')).toEqual(['found', 0]); // a Live Activity's own
  expect(await is(async () => PASS, 'bb.X1.abcdefg')).toEqual(['over', 0]);
  const o = world({ fix: at(46.8), plane: false });
  await o.a.open('p1'); o.a.showHome(); o.later(410000);
  expect([state(o), o.where().place.kind]).toEqual(['ended', 'here']);
});
