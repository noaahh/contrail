import { expect, test } from 'bun:test';
import { chooseHome, newWhere, onFix, type Fix } from '../lib/place';
import type { Plane } from '../passes/cue';
import { hhmm } from '../passes/words';
import { createSurfaces } from './surfaces';
import { activityOf, mayStart, nextFrom, nextOf, timelineOf, UNCONFIGURED, widgetId, type ActivityProps, type Snapshot, type WidgetProps } from './words';

const HOME = { lat: 46.5, lon: 7.5 }, T = new Date(2026, 5, 20, 20, 38).getTime(), MIN = 60000;
const fix = (lat: number, at = T, speed = 0): Fix => ({ lat, lon: 7.5, accuracy: 8, at, speed });
const at = (lat: number) => onFix(newWhere('auto', T, true), fix(lat), HOME, T);
const plane = (o: Partial<Plane> = {}): Plane => ({ id: 'aa.IBE631.abcdefg', hex: 'aa', name: 'Iberia A319', callsign: 'IBE631', originCity: 'Madrid', destinationCity: 'Zurich', now: { bearing: 200, elevation: 3, dist: 40000 }, hidden: null, inView: false, opening: { at: T + 4 * MIN, bearing: 225, elevation: 40 }, closesAt: T + 7 * MIN, pass: true, receding: false, turning: false, lostAt: null, fixAt: T, reason: null, motion: null, ...o }) as Plane;
const watching = (o: object = {}) => ({ plane: plane(), now: T, feed: { state: 'live', at: T } as any, hills: 'ready' as const, where: at(46.5), home: HOME, spotted: false, ...o });

test('a Live Activity only stands for a sure, coming opening', () => {
  const a = activityOf(watching()) as ActivityProps;
  expect(a).toEqual({ home: true, name: 'Iberia A319', where: 'South west · halfway up', short: 'SW', from: T, at: T + 4 * MIN, time: '20:42', note: '' });
  expect(JSON.stringify(activityOf(watching({ where: at(46.6) })))).not.toMatch(/46\.|7\.5|lat|lon/); // never where you are
  expect(activityOf(watching({ where: at(46.6) }))).toMatchObject({ home: false, note: 'From your position at 20:38' });
  for (const o of [{ plane: null }, { spotted: true }, { feed: { state: 'offline', at: T } }, { plane: plane({ turning: true }) }, { plane: plane({ inView: true }) }, { plane: plane({ lostAt: T }) }, { plane: plane({ opening: null, hidden: 'hill' }) }, { plane: plane({ opening: { at: T - 1, bearing: 1, elevation: 1 } }) },
    { where: { ...chooseHome(at(46.9)) } }]) expect(activityOf(watching(o))).toBe('end');
  for (const o of [{ hills: 'flat' }, { hills: 'loading' }, { feed: { state: 'delayed', at: T } }, { feed: { state: 'starting', slow: false } }]) expect(activityOf(watching(o))).toBe('keep');
  expect(mayStart(a, at(46.5), T)).toBe(true);
  expect(mayStart(a, at(46.5), T - 2 * MIN)).toBe(false); // more than five minutes off
  expect(mayStart(a, onFix(at(46.6), fix(46.6005, T + 5000, 2), HOME, T + 5000), T)).toBe(false); // walking
});

const live = (next: Snapshot['next'], t = T): Snapshot => ({ at: t, state: 'live', next });
const lines = (s: Snapshot) => timelineOf(s).map((e) => [hhmm(e.at), e.props.title, e.props.line, e.props.time, e.props.asOf].filter(Boolean).join('|'));
test('a widget names an estimate, then says what it no longer knows', () => {
  const n = nextOf([plane({ id: 'x', hex: 'bb', turning: true, opening: { at: T + MIN, bearing: 0, elevation: 20 } }), plane()], T);
  expect(lines(live(n))).toEqual(['20:38|Next at home|Iberia A319|20:42|As of 20:38', '20:42|Check the sky|Last estimate 20:42', '20:45|Open Contrail|Updated 20:38', '00:00|Open Contrail|Updated Sat 20:38']);
  expect(timelineOf(live(n))[0].props).toMatchObject({ short: 'SW · halfway up', where: 'South west · halfway up', route: 'Madrid to Zurich', rect: 'Home · 20:42 · SW', inline: 'Home · Est. 20:42 · SW', url: 'contrail://find?pass=w-aa-IBE631' });
  expect(timelineOf(live(nextOf([plane({ opening: { at: T + 9 * MIN, bearing: 90, elevation: 80 } })], T)))[0].props).toMatchObject({ time: 'Around 20:47', short: 'Overhead' });
  const late = new Date(2026, 5, 20, 23, 57).getTime();
  expect(lines(live(nextOf([plane({ opening: { at: late + 8 * MIN, bearing: 90, elevation: 20 }, closesAt: late + 12 * MIN })], late), late))).toEqual(['23:57|Next at home|Iberia A319|Around Sun 00:05|As of 23:57', '00:00|Next at home|Iberia A319|Around 00:05|As of Sat 23:57', '00:05|Check the sky|Last estimate 00:05', '00:09|Open Contrail|Updated Sat 23:57']);
  expect(lines(live(null))).toEqual(['20:38|No passes forecast|As of 20:38', '21:08|Open to refresh|As of 20:38']);
  expect(lines({ at: T, state: 'offline', next: null })[0]).toBe('20:38|Offline · 20:38');
  expect(lines({ at: T, state: 'elsewhere', next: null })).toEqual(['20:38|Check home sky']);
  for (const s of [live(n), live(null)]) { const e = timelineOf(s); expect(e.map((x) => x.at)).toEqual(e.map((x) => x.at).sort((a, b) => a - b)); }
});
const ROW = { hex: 'cc', name: 'Swiss A220', callsign: 'SWR1', originCity: null, destinationCity: 'Lisbon', turning: false, window: { start: 120, best: 200, end: 260, startBearing: 90, startElevation: 20 } };

function world(where = at(46.5), answer: () => Promise<any> = async () => ({ now: T, passes: [ROW] })) {
  const said: string[] = [], shown: any[] = [], writes: [Date, WidgetProps][][] = [], subs = new Set<() => void>(), W = { where, e: { now: T, feed: { state: 'live', at: T }, hills: 'ready', seen: true, pinned: null as Plane | null, passes: [plane()], at: { atHome: where.place.kind === 'home' } } as any, kept: null as string | null };
  let id = 0;
  const make = (): any => { const x = { id: `${++id}`, getId: () => x.id, update: async (p: any) => { said.push(`update ${p.time} ${p.short}`); }, end: async () => { said.push(`end ${x.id}`); shown.splice(shown.indexOf(x), 1); } }; shown.push(x); return x; };
  make(); // left over from an earlier launch
  const s = createSurfaces({
    out: { FindActivity: { start: (p, url) => { said.push(`start ${p.time} ${url}`); return make(); }, getInstances: () => [...shown] }, NextPass: { updateTimeline: (e) => { writes.push(e.map((x) => [x.date, x.props])); } } },
    engine: { get: () => W.e, subscribe: (fn) => { subs.add(fn); return () => {}; } }, location: { get: () => ({ where: W.where }) }, home: HOME, now: () => W.e.now, skew: () => 0, spotted: () => false, readPasses: answer, store: { load: () => W.kept, save: (t) => { W.kept = t; } },
  });
  return { W, s, said, writes, step: (o: object = {}) => { Object.assign(W.e, o); s.step(); } };
}
test('one activity for each Find, ended as soon as it would mislead', () => {
  const o = world(), p = plane();
  expect(o.said).toEqual(['end 1']); // the old one is taken down on launch
  o.step({ pinned: plane({ opening: { at: T + 8 * MIN, bearing: 225, elevation: 40 } }) });
  expect(o.said.length).toBe(1); // too early, it waits
  o.step({ pinned: p }); o.step(); o.step({ pinned: plane({ opening: { at: T + 4 * MIN + 20000, bearing: 226, elevation: 40 } }) });
  o.step({ pinned: plane({ opening: { at: T + 5 * MIN, bearing: 226, elevation: 40 } }) }); o.step({ pinned: plane({ opening: { at: T + 5 * MIN, bearing: 270, elevation: 40 } }) });
  expect(o.said.slice(1)).toEqual(['start 20:42 contrail://find?pass=aa.IBE631.abcdefg', 'update 20:43 SW', 'update 20:43 W']);
  o.s.setActive(false); o.step({ feed: { state: 'offline', at: T } });
  expect(o.said.length).toBe(4); // locked: it stays
  o.W.e.feed = { state: 'starting', slow: false }; o.s.setActive(true);
  expect(o.said.length).toBe(4); // still being asked
  o.step({ feed: { state: 'live', at: T }, pinned: plane({ turning: true }) });
  o.step({ pinned: p });
  expect(o.said.slice(4)).toEqual(['end 2']); // and none again for the same Find
  o.step({ pinned: null }); o.step({ pinned: p }); o.W.where = at(46.52); o.step();
  expect(o.said.slice(5)).toEqual(['start 20:42 contrail://find?pass=aa.IBE631.abcdefg', 'end 3']); // you moved
});
test('widgets are about home, also when you are not there', async () => {
  const o = world();
  o.step();
  expect([o.writes.length, o.writes[0][0][1].line]).toEqual([1, 'Iberia A319']);
  o.step({ now: T + 60000 }); expect(o.writes.length).toBe(1);
  o.step({ now: T + 6 * MIN, passes: [] }); expect(o.writes.length).toBe(2);
  expect(o.s.known('w-aa-IBE631')?.name).toBe('Iberia A319');
  expect([o.s.known('w-aa-IBE999'), o.s.known('p1')]).toEqual([null, null]);
  const away = world(at(46.9));
  away.step(); await Bun.sleep(1);
  expect(away.writes[0][0][1]).toMatchObject({ line: 'Swiss A220', time: '20:40', route: 'To Lisbon' });
  const old = world(at(46.9), async () => { throw new Error('404'); });
  old.step(); await Bun.sleep(1);
  expect(old.writes[0][0][1].title).toBe('Check home sky');
  expect(nextFrom({ now: T, passes: [{ ...ROW, turning: true }, { ...ROW, window: undefined }, { ...ROW, window: { ...ROW.window, start: 0 } }] })).toBeNull();
  expect(widgetId({ hex: '~a1b2c3', callsign: null })).toBe('w-_a1b2c3-');
  const none = createSurfaces({ ...({ engine: { get: () => o.W.e, subscribe: () => () => {} }, location: { get: () => ({ where: at(46.5) }) }, home: HOME, now: () => T, skew: () => 0, spotted: () => false, readPasses: async () => null, store: { load: () => null, save() {} } } as const), out: null });
  none.step(); none.setActive(false); none.setActive(true); none.close(); // Expo Go: nothing at all
});

// The layouts as the extension gets them: strings that may use nothing but @expo/ui.
test('the layouts run on their own', async () => {
  const babel = await import('@babel/core' as string), file = new URL('./layouts.tsx', import.meta.url).pathname, root = new URL('../..', import.meta.url).pathname;
  const { code } = babel.transformSync(await Bun.file(file).text(), { filename: file, cwd: root, root, caller: { name: 'metro', platform: 'ios', isDev: false, supportsStaticESM: true } });
  const src = [...(code as string).matchAll(/`(function(?:\\.|[^`\\])*)`/g)].map((m) => new Function(`return \`${m[1]}\``)() as string);
  expect(src.length).toBe(2);
  const types = await Bun.file(`${root}node_modules/@expo/ui/build/swift-ui/index.d.ts`).text() + await Bun.file(`${root}node_modules/@expo/ui/build/swift-ui/modifiers/index.d.ts`).text();
  const jsx = (type: any, { children, ...props }: any) => ({ type, props, children: [children].flat(9).filter(Boolean) });
  const known: any = { Date, Math, _jsx: jsx, _jsxs: jsx, _jsxDEV: jsx, undefined };
  const g = new Proxy({}, { has: () => true, get: (_, k) => { if (k === Symbol.unscopables) return undefined; const n = String(k); if (n in known) return known[n]; if (!new RegExp(`\\b${n}\\b`).test(types)) throw new Error(`"${n}" does not exist in the extension`); return /^[A-Z]/.test(n) ? n : (...a: any[]) => ({ $type: n, a }); } });
  const [activity, widget] = src.map((s) => new Function('g', `with (g) { return (${s}) }`)(g));
  const texts = (n: any): string[] => (n == null || n === false ? [] : typeof n === 'string' ? [n] : Array.isArray(n) ? n.flatMap(texts) : n.type ? [...(n.props.timerInterval ? [`timer to ${hhmm(+n.props.timerInterval.upper)}`] : n.props.systemName ? [`<${n.props.systemName}>`] : []), ...texts(n.children)] : Object.entries(n).map(([k, v]) => `${k}: ${texts(v).join(' | ')}`));
  const a = activityOf(watching()) as ActivityProps;
  expect(texts(activity(a, {}))).toEqual(['banner: <airplane> | Home · Iberia A319 | South west · halfway up | Est. 20:42 · Open to check | timer to 20:42', 'compactLeading: <house.fill> | SW', 'compactTrailing: timer to 20:42', 'minimal: <house.fill>', 'expandedLeading: <airplane> | Home · Iberia A319', 'expandedTrailing: timer to 20:42', 'expandedBottom: South west · halfway up | Est. 20:42 · Open to check']);
  expect(texts(activity(a, { isStale: true })).slice(0, 4)).toEqual(['banner: <airplane> | Iberia A319 | Estimated for 20:42 | Open to check', 'compactLeading: <airplane>', 'compactTrailing: 20:42', 'minimal: <airplane>']);
  const w = timelineOf(live(nextOf([plane()], T)))[0].props, is = (f: string, p = w) => texts(widget(p, { widgetFamily: f }));
  expect(is('systemSmall')).toEqual(['Next at home', '20:42', 'Iberia A319', 'SW · halfway up', 'As of 20:38']);
  expect(is('systemMedium')).toEqual(['Next at home', '20:42', 'Iberia A319', 'As of 20:38', 'South west · halfway up', 'Madrid to Zurich']);
  expect(is('accessoryRectangular')).toEqual(['Home · 20:42 · SW', 'Iberia A319', 'As of 20:38']);
  expect(is('accessoryInline')).toEqual(['Home · Est. 20:42 · SW']);
  expect(['systemSmall', 'accessoryRectangular', 'accessoryInline'].map((f) => is(f, UNCONFIGURED).join('|'))).toEqual(['<airplane>|Connect Contrail', 'Connect Contrail', 'Connect Contrail']);
});
