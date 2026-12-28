import { expect, test } from 'bun:test';
import { flatHorizon } from '@core/horizon.js';
import { createClock } from '../lib/clock';
import { cueOf } from '../passes/cue';
import { createEngine, type Scene } from './engine';
import { createHorizons, type Hills, type Horizon } from './horizon';

const config = {
  location: { lat: 46.5, lon: 7.5, alt: 400, eyeHeightM: 10 }, radiusNm: 60, nearHomeNm: 15, airports: [], map: null,
  blocked: [], elevation: { url: 'x', maximumLevel: 12 },
} as any;
const T = Date.UTC(2026, 0, 5, 12);
// Flying north straight over home, `km` south of it now, `east` km to the side.
const plane = (hex: string, km: number, t: number, o: any = {}) => ({
  hex, flight: 'IBE631 ', lat: 46.5 - km / 111.195, lon: 7.5 + (o.east ?? 0) / 111.195 / Math.cos(46.5 * Math.PI / 180), alt_baro: 33000, alt_geom: 33000, gs: 420, track: 0, baro_rate: 0, t: 'A319', r: 'EC-TST', pos_at: t, route: null, ...o,
});
const SPEED = 420 * 0.514444;

function setup(hillsOf?: (n: number) => Promise<Hills>) {
  let now = T, n = 0;
  const feeds: any[] = [], scenes: Scene[] = [], horizons: any[] = [];
  const flat: Hills = { ground: 450, horizon: { ...(flatHorizon(10) as Horizon), flat: false }, state: 'ready' };
  const e = createEngine({
    config, geoid: { undulation: () => 50 }, clock: createClock(() => now),
    watch: (o) => { feeds.push(o); }, hills: () => hillsOf?.(n++) ?? Promise.resolve(flat),
    minElev: () => 10, log: () => [], stats: () => null, onScene: (s) => scenes.push(s), onHorizon: (h, b, s) => horizons.push(s),
  });
  return {
    e, feeds, scenes, horizons, flat, now: () => now,
    send(ac: any[], more: any = {}) { feeds.at(-1).onData({ now, ac, sources: [{ id: 's', at: now }], ...more }); },
    later(ms: number) { now += ms; e.tick(); },
  };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test('a pass over home: when it opens and where, then live, then over', async () => {
  const s = setup();
  s.e.stand(null, null); await settle();
  s.send([plane('aaa111', 120, T)]);
  const p = s.e.get().passes[0];
  expect(p.name).toBe('Iberia A319');
  expect(p.opening!.at).toBeGreaterThan(T);
  // It comes up through 10 degrees where it is about 10 km up and 55 km out.
  expect(Math.abs(p.opening!.elevation - 10)).toBeLessThan(0.6);
  expect(Math.abs(p.opening!.bearing - 180)).toBeLessThan(1);
  expect(s.e.get().featured?.id).toBe(p.id);
  const c = cueOf(p, { now: s.now(), feed: s.e.get().feed, hills: 'ready' });
  expect(c.kind).toBe('forecast');
  const wait = p.opening!.at - T;
  for (let t = 10000; t <= wait + 5000; t += 10000) { s.later(10000); s.send([plane('aaa111', 120 - (SPEED * t) / 1e6, s.now())]); }
  const q = s.e.get().passes[0];
  expect(q.id).toBe(p.id); expect(q.inView).toBe(true); expect(q.opening).toBeNull();
  expect(cueOf(q, { now: s.now(), feed: s.e.get().feed, hills: 'ready' }).time).toBe('Look now');
});

test('a chosen plane that vanishes is lost, not replaced', async () => {
  const s = setup();
  s.e.stand(null, null); await settle();
  s.send([plane('aaa111', 30, T), plane('bbb222', 25, T, { flight: 'SWR1' })]);
  const id = s.e.get().passes.find((p) => p.hex === 'aaa111')!.id;
  s.e.select(id); s.later(12000);
  s.send([plane('bbb222', 22, s.now(), { flight: 'SWR1' })]);
  expect(s.e.get().selected).toMatchObject({ id, lostAt: T });
  s.later(3000);
  s.send([plane('aaa111', 27, s.now()), plane('bbb222', 22, s.now(), { flight: 'SWR1' })]);
  expect(s.e.get().selected).toMatchObject({ id, lostAt: null });
  // The same aircraft later on another flight is not it.
  s.later(5000); s.send([plane('aaa111', 27, s.now(), { flight: 'IBE99' })]);
  expect(s.e.get().selected!.lostAt).not.toBeNull();
});

test('a turn takes the forecast away until two straight fixes', async () => {
  const s = setup();
  s.e.stand(null, null); await settle();
  s.send([plane('aaa111', 90, T)]); s.later(10000);
  s.send([plane('aaa111', 88, s.now(), { track: 20 })]);
  const at = () => [...s.e.get().passes, ...s.e.get().others].find((p) => p.hex === 'aaa111');
  s.e.select(s.e.get().passes[0]?.id ?? null);
  s.later(10000); s.send([plane('aaa111', 86, s.now(), { track: 0 })]);
  const id = (at() ?? s.e.get().selected)?.id ?? null;
  expect(id === null || (at() ?? s.e.get().selected)!.turning).toBe(true);
  s.later(10000); s.send([plane('aaa111', 84, s.now())]); s.later(10000); s.send([plane('aaa111', 82, s.now())]);
  expect(at()!.turning).toBe(false); expect(at()!.opening).not.toBeNull();
});

test('a walk near home keeps the feed and the trails, and asks for nothing about you', async () => {
  const s = setup();
  s.e.stand(null, null); await settle();
  for (let i = 0; i < 4; i++) { s.send([plane('aaa111', 30 - i * 2, s.now())]); s.later(9000); }
  const trail = s.scenes.at(-1)!.planes[0].trail.length, bearing = s.e.get().passes[0].now.bearing;
  s.e.stand({ lat: 46.5, lon: 7.55 }, 1.7); await settle();
  expect(s.feeds.length).toBe(1); expect(s.feeds[0].place).toBeNull();
  expect(s.scenes.at(-1)!.planes[0].trail.length).toBe(trail);
  expect(Math.abs(s.e.get().passes[0].now.bearing - bearing)).toBeGreaterThan(5);
  expect(s.e.get().location).toMatchObject({ alt: null, eyeHeightM: 1.7 });
});

test('far away the server watches there; steps inside its grid keep the connection', async () => {
  const s = setup();
  s.e.stand(null, null); await settle(); s.send([plane('aaa111', 30, T)]);
  s.e.stand({ lat: 47.51, lon: 8.52 }, 1.7); await settle();
  expect(s.feeds.length).toBe(2); expect(s.feeds[0].signal.aborted).toBe(true);
  expect(s.feeds[1].place).toEqual({ lat: 47.51, lon: 8.52 });
  expect(s.e.get()).toMatchObject({ aircraft: 0, seen: false });
  s.feeds[0].onData({ now: T, ac: [plane('aaa111', 30, T)], sources: [] }); // an answer that was on its way
  expect(s.e.get().aircraft).toBe(0);
  s.e.stand({ lat: 47.512, lon: 8.52 }, 1.7); expect(s.feeds.length).toBe(2);
  s.e.stand({ lat: 47.62, lon: 8.52 }, 1.7); expect(s.feeds.length).toBe(3);
  s.feeds[2].onError({ status: 503 }); expect(s.e.get().busy).toBe(true);
});

test('hills worked out for a place you have left are thrown away; planes do not wait for them', async () => {
  const done: ((h: Hills) => void)[] = [];
  const s = setup(() => new Promise((r) => done.push(r)));
  s.e.stand({ lat: 46.52, lon: 7.5 }, 1.7);
  s.send([plane('aaa111', 20, T)]);
  expect(s.e.get().hills).toBe('loading'); expect(s.scenes.at(-1)!.planes.length).toBe(1);
  s.e.stand({ lat: 46.6, lon: 7.5 }, 1.7);
  s.later(20000);
  expect(done.length).toBe(2);
  done[0](s.flat); await settle();
  expect(s.e.get().hills).toBe('loading');
  done[1](s.flat); await settle();
  expect(s.e.get().hills).toBe('ready');
});

test('a feed that goes quiet freezes the planes, then removes them', async () => {
  const s = setup();
  s.e.setActive(true); s.e.stand(null, null); await settle();
  s.send([plane('aaa111', 30, T)]);
  s.later(20000);
  expect(s.e.get().feed.state).toBe('delayed'); expect(s.scenes.at(-1)).toMatchObject({ dim: true, until: T + 15000 });
  s.later(45000);
  expect(s.e.get().feed.state).toBe('offline'); expect(s.scenes.at(-1)!.planes).toEqual([]); expect(s.e.onMap()).toEqual([]);
  s.e.close();
});

test('the details of a chosen plane reach it, and stay when you walk on', async () => {
  const s = setup();
  s.e.stand(null, null); await settle();
  s.send([plane('aaa111', 60, T, { t: null, r: null }), plane('bbb222', 40, T)]);
  s.e.select(s.e.get().passes.find((p) => p.hex === 'aaa111')!.id);
  expect(s.e.get().selected).toMatchObject({ photo: null, metaStatus: 'pending' });
  s.e.setMeta('aaa111', { status: 'ok', aircraft: { icaoType: 'A319', registration: 'EC-AAA', photo: 'https://a.example/1.jpg' } });
  expect(s.e.get().selected).toMatchObject({ photo: 'https://a.example/1.jpg', metaStatus: 'ok', registration: 'EC-AAA' });
  s.e.stand({ lat: 46.503, lon: 7.5 }, null);
  expect(s.e.get().selected).toMatchObject({ photo: 'https://a.example/1.jpg', metaStatus: 'ok' });
  expect(s.e.get().passes.find((p) => p.hex === 'bbb222')).toMatchObject({ photo: null, metaStatus: 'pending' });
});

test('another place, another feed: the chosen flight is taken along if it is in that sky, never another', async () => {
  const s = setup(), far = { lat: 47.5, lon: 9 };
  const chosen = async (there: any[]) => {
    s.e.stand(null, null); await settle();
    s.send([plane('aaa111', 60, s.now())]);
    s.e.select(s.e.get().passes[0].id);
    s.e.stand(far, null); await settle();
    s.send(there);
    return s.e.get();
  };
  const near = (hex: string, o = {}) => ({ ...plane(hex, 0, s.now(), o), lat: 47.4, lon: 9 });
  expect((await chosen([near('aaa111')])).selected).toMatchObject({ hex: 'aaa111', lostAt: null });
  s.e.stand(null, null);
  const gone = await chosen([near('ccc333')]);
  expect([gone.selected, gone.absent?.hex]).toEqual([null, 'aaa111']);
  s.e.select(null);
  expect(s.e.get().absent).toBeNull();
});

test('a route the plane does not fly stays in doubt when you walk on', async () => {
  const s = setup(), airport = (code: string, lat: number, lon: number) => ({ code, city: code, lat, lon });
  s.e.stand(null, null); await settle();
  const one = (km: number) => plane('aaa111', km, s.now(), { route: { origin: airport('VIE', 48.11, 16.57), destination: airport('MAD', 40.47, -3.56) } });
  const fly = () => { for (const km of [60, 58, 56]) { s.later(10000); s.send([one(km)]); } };
  s.send([one(62)]); fly();
  s.e.select(s.e.get().passes[0].id);
  expect(s.e.get().selected).toMatchObject({ routeStatus: 'ok', fit: 'away', vsKnown: true });
  s.e.stand({ lat: 46.503, lon: 7.5 }, null);
  expect(s.e.get().selected).toMatchObject({ fit: 'away' });
  s.later(1000); s.send([plane('aaa111', 55, s.now(), { baro_rate: null })]);
  expect(s.e.get().selected).toMatchObject({ routeStatus: 'none', fit: null, vsKnown: false });
});

test('a phone whose clock is ahead still hears that updates are late', async () => {
  const s = setup();
  s.e.stand(null, null); await settle(); s.later(10000);
  const at = s.now() - 600000;
  s.feeds.at(-1).onData({ now: at, ac: [], sources: [{ id: 's', at }] });
  expect(s.e.get().feed.state).toBe('live');
  s.later(16000);
  expect(s.e.get().feed.state).toBe('delayed');
});
test('a plane is live while there is news of it, and only then', async () => {
  const s = setup();
  s.e.stand(null, null); await settle();
  s.send([plane('aaa111', 60, T)]);
  const id = s.e.get().passes[0].id;
  expect(s.e.live(id)?.hex).toBe('aaa111');
  s.later(16000); s.send([]);
  expect([s.e.live(id), s.e.get().passes.length]).toEqual([null, 0]);
});

test('a cached horizon is reused for the same datum and rebuilt when the datum changes', async () => {
  const mem = new Map<string, string>(), loc = { lat: 46.5, lon: 7.5, alt: null, eyeHeightM: 1.7 };
  const tile = { rgba: new Uint8Array(16).fill(128), size: 2 };
  let runs = 0;
  const h = createHorizons({
    store: { get: (k) => mem.get(k) ?? null, set: (k, v) => { mem.set(k, v); } },
    fetchTile: async () => tile,
    run: (async () => ({ ground: 450 + ++runs, horizon: flatHorizon(1.7) as Horizon })) as any,
    geoid: async () => ({ undulation: () => 50 }),
  });
  const src = { url: 'https://t.example/{z}/{x}/{y}.webp', maximumLevel: 12, datum: 'geoid' as const };
  const a = await h.load(loc, src, new AbortController().signal);
  const b = await h.load(loc, src, new AbortController().signal);
  const c = await h.load(loc, { ...src, datum: 'ellipsoid' }, new AbortController().signal);
  expect([a.ground, b.ground, c.ground, runs]).toEqual([501, 501, 452, 2]);
});
