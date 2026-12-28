import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { fromHome } from '../server/aircraft.js';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { flatHorizon } from '../core/horizon.js';
import { createAntenna, isMute } from './antenna.js';
import { createLive, createPlanes, createReplay } from './planes.js';
import { handler } from './receiver.js';

const location = { lat: 47.3779, lon: 8.5403, alt: 408, eyeHeightM: 1.7 }; // the example location
const T = 1_800_000_000_000;
// A plane km away towards the north, high enough to be over the curve of the earth.
const north = (hex, km, more) => ({ hex, lat: location.lat + km / 111.19, lon: location.lon, alt_baro: 36000, gs: 0, track: 0, pos_at: T, flight: 'TST1', ...more });
const HEARD = [0x100, 0x140, 0x180, 0x1c0, 0x200].map((n) => n.toString(16)).filter((h) => !isMute(h)), hex = HEARD[0];
const MUTE = Array.from({ length: 40 }, (_, i) => (0x100 + i).toString(16)).find(isMute);
function listen(planes, seconds = 60, setup = () => {}) {
  const a = createAntenna({ location });
  setup(a);
  for (let s = 0; s < seconds; s++) a.tick(planes, T + s * 1000);
  return a;
}
const one = (a, h = hex, now = T + 59000) => a.aircraft(now).aircraft.find((p) => p.hex === h);

describe('the made-up antenna', () => {
  test('further away is fainter and heard less often, and too far not at all', () => {
    const [near, far] = [15, 150].map((km) => one(listen([north(hex, km)])));
    expect(near.rssi).toBeGreaterThan(far.rssi + 15);
    expect(near.messages).toBeGreaterThan(far.messages);
    expect(far.messages).toBeGreaterThan(20);
    expect(near.rssi).toBeLessThan(0);
    expect(one(listen([north(hex, 700)]))).toBeUndefined(); // below the horizon
  });
  test('a hill in front of it silences a plane', () => {
    const wall = flatHorizon(1.7);
    wall.bands[0].angle.fill(30);
    expect(one(listen([north(hex, 100)], 60, (a) => a.stand(wall, 455)))).toBeUndefined();
    expect(one(listen([north(hex, 5)], 60, (a) => a.stand(wall, 455))).messages).toBeGreaterThan(200); // over the hill
  });
  test('a plane without ADS-B is heard, but not where it is or what it is called', () => {
    const p = one(listen([north(MUTE, 20)]), MUTE);
    expect(p).toMatchObject({ type: 'mode_s', alt_baro: 36000 });
    expect([p.lat, p.seen_pos, p.flight]).toEqual([undefined, undefined, undefined]);
  });
  test('the same seed hears the same, counts add up, and what falls silent is forgotten', () => {
    const planes = [north(hex, 40), north(MUTE, 30)], a = listen(planes), now = T + 59000;
    expect(a.aircraft(now)).toEqual(listen(planes).aircraft(now));
    const { messages, aircraft } = a.aircraft(now);
    expect(aircraft.reduce((s, p) => s + p.messages, 0)).toBe(messages);
    expect(a.stats(now).last1min.messages).toBe(messages);
    a.tick([], T + 125000);
    expect(a.aircraft(T + 125000).aircraft).toEqual([]);
    expect(a.stats(T + 125000).last1min.messages).toBe(0);
  });
});

describe('where its planes come from', () => {
  test('a recording runs in a loop, moved to now', () => {
    const frame = (now) => ({ now, ac: [{ hex: 'a', pos_at: now - 500 }], sources: [{ id: 's', at: now }] });
    const at = createReplay([frame(1000), frame(3000), frame(5000)], T);
    expect([T, T + 2500, T + 4000, T + 6000, T + 8100].map((t) => at(t).ac[0].pos_at - T)).toEqual([-500, 1500, 3500, 5500, 7500]);
  });
  test('the live sky leaves out what an own receiver heard, and refuses a simulated server', async () => {
    const body = { ac: [{ hex: 'a', src: 'garden' }, { hex: 'b', src: 'adsb.lol' }], sources: [{ id: 'garden', own: true }, { id: 'adsb.lol', own: false }] };
    const live = createLive({ url: 'http://x/', fetch: async (u) => { expect(u).toBe('http://x/api/aircraft'); return Response.json(body); } });
    await live.pull();
    expect(live.at().map((a) => a.hex)).toEqual(['b']);
    const loop = createLive({ url: 'http://x', fetch: async () => Response.json({ ...body, sources: [{ id: 'adsb.lol', simulated: true }] }) });
    await loop.pull();
    expect(loop.at()).toEqual([]);
  });
  test('an unknown one is an error', () => { expect(() => createPlanes({ from: 'mars' })).toThrow(/mars/); });
});

// The real server on it, over HTTP, as it will be on the real receiver.
describe('the server on a fake receiver', () => {
  const dir = mkdtempSync(join(tmpdir(), 'contrail-sim-')), planes = createPlanes({ location, radiusNm: 60, count: 80, seed: 1 });
  const antenna = createAntenna({ location });
  const sim = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: handler({ antenna, planes }) }), url = `http://localhost:${sim.port}`;
  const env = { PLANE_GAZING_CONFIG: join(dir, 'config.json'), SIMULATE: url };
  afterAll(() => { sim.stop(true); rmSync(dir, { recursive: true }); });

  test('SIMULATE takes every plane from there and keeps apart, with nothing looked up or sent', async () => {
    await Bun.write(env.PLANE_GAZING_CONFIG, JSON.stringify({ location, airports: [], elevation: null, dataDir: join(dir, 'data'), sources: [{ kind: 'adsb-api' }] }));
    const config = loadConfig(env);
    expect(config.sources.map((s) => [s.url, s.simulated])).toEqual([[url, true], [`${url}/v2`, true]]);
    expect([config.simulated, config.dataDir, config.lookup.url, config.webPush]).toEqual([true, join(dir, 'data', 'simulated'), null, null]);
    expect(loadConfig({ PLANE_GAZING_CONFIG: env.PLANE_GAZING_CONFIG }).simulated).toBe(false);

    for (let s = 10; s >= 0; s--) antenna.tick(planes.at(Date.now() - s * 1000), Date.now() - s * 1000);
    const app = createApp(config), get = async (path) => (await app.handle(new Request(`http://x${path}`))).json();
    await app.feed.refresh();
    const { sources } = await get('/api/sources'), [own, net] = sources;
    expect(sources.map((s) => [s.simulated, s.error])).toEqual([[true, null], [true, null]]);
    expect(own.heard).toBeGreaterThan(40);
    expect(own.unplaced).toBeGreaterThan(0);
    expect(own.msgRate).toBeGreaterThan(1);
    expect(net.count).toBeGreaterThan(40);
    expect((await get('/api/config')).simulated).toBe(true);

    // One plane both have: the network's position is older, and how it is heard is only known for yours.
    const { ac } = await get('/api/aircraft'), seen = await Promise.all(ac.map((a) => get(`/api/reception/${a.hex}`)));
    const both = seen.find((r) => r.sources.every((s) => s.aircraft));
    expect(both.sources[0].aircraft.pos_at - both.sources[1].aircraft.pos_at).toBeGreaterThan(1000);
    expect([both.sources[0].reception.level < 0, both.sources[1].reception]).toEqual([true, null]);
    const [a, b] = both.sources.map((s) => fromHome(location, s.aircraft.lat, s.aircraft.lon).dist);
    expect(Math.abs(a - b)).toBeLessThan(3000); // a few seconds of flight
    expect(seen.some((r) => !r.sources[1].aircraft)).toBe(true); // only yours
    await app.stop();
  });

  test('real and simulated data never share a database, and a wrong address is refused', async () => {
    const real = join(dir, 'real'), made = join(dir, 'made');
    openStore(real).close(); openStore(made, { simulated: true }).close();
    openStore(real).close(); openStore(made, { simulated: true }).close(); // each opens its own again
    expect(() => openStore(real, { simulated: true })).toThrow(/holds real data/);
    expect(() => openStore(made)).toThrow(/holds simulated data/);

    await Bun.write(join(dir, 'wrong.json'), JSON.stringify({ location, airports: [], sources: [{ kind: 'readsb', url }, { kind: 'adsb-api', url: `${url}/v2` }] }));
    const app = createApp(loadConfig({ PLANE_GAZING_CONFIG: join(dir, 'wrong.json') }), { store: openStore(null) });
    await app.feed.refresh();
    expect(app.feed.snapshot().ac).toEqual([]);
    expect(app.feed.sources().every((s) => /simulated receiver/.test(s.error))).toBe(true);
    await app.stop();
  });
});
