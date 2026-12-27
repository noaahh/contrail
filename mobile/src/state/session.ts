import { createContext, useContext, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import * as Network from 'expo-network';
import { randomUUID } from 'expo-crypto';
import { apiUrl, createApi } from '@core/api.js';
import { timeoutSignal } from '@core/signal.js';
import { parseStars } from '@core/astro.js';
import { parseGeoid } from '@core/geoid.js';
import { createClock } from '../lib/clock';
import { createLogbook } from '../lib/logbook';
import { createEngine, type Scene } from '../engine/engine';
import { heavens, type Catalogue, type Heavens } from '../engine/heavens';
import { createHorizons, type Geoid, type Horizon } from '../engine/horizon';
import type { Config } from '../lib/server';
import { pointOf } from '../lib/place';
import { createAlerts } from '../lib/alert';
import { layouts } from '../surfaces';
import { createSurfaces } from '../surfaces/surfaces';
import { createPhotos } from '../lib/photos';
import { partition, storage } from '../lib/storage';
import { eventSource } from '../lib/stream';
import { inBackground } from '../lib/worker';
import { photoStore, readAsset, readTile, streamFetch } from './platform';
import { createLocation } from './location';
import { settings } from './settings';

// Everything that belongs to one server while the app is connected to it: feed, position, logbook,
// the sky's own state. Made after Connect, closed when another server is chosen.
let catalogue: Promise<Catalogue | null> | null = null, geoid: Promise<Geoid> | null = null;
const stars = () => (catalogue ??= readAsset(require('../../../core/assets/stars.bin')).then((b) => parseStars(b) as Catalogue).catch(() => null));
const loadGeoid = () => (geoid ??= import('fflate').then(async ({ gunzipSync }) => {
  const b = gunzipSync(await readAsset(require('../../../core/assets/egm2008-30min.bin')));
  return parseGeoid(b.slice().buffer as any) as Geoid;
}).catch((e) => { console.warn('geoid', e); geoid = null; return { undulation: () => 0 }; }));

export type Painter = { scene(s: Scene): void; heavens(h: Heavens): void; horizon(h: Horizon, blocked: Config['blocked'], dim: boolean): void };

export async function openSession(origin: string, config: Config) {
  const api = createApi(origin), clock = createClock(), EventSource = eventSource(streamFetch);
  const N = await loadGeoid(), cat = await stars();
  let painter: Painter | null = null, scene: Scene | null = null, sky: Heavens | null = null, ridge: [Horizon, Config['blocked'], boolean] | null = null;
  let stats: any = null, closed = false;
  const log = createLogbook({
    api: { list: api.readSightings, put: api.putSighting, remove: api.deleteSighting, removePlace: api.deleteSightingPlace },
    store: { load: () => storage.get(partition(origin, 'log')), save: (t) => storage.set(partition(origin, 'log'), t) },
    newId: () => randomUUID().replace(/-/g, '').slice(0, 16), now: clock.now,
  });
  const horizons = createHorizons({ store: storage, fetchTile: readTile, run: inBackground, geoid: async () => N });
  const engine = createEngine({
    config, geoid: N, clock,
    watch: (o) => api.watchAircraft({ ...o, EventSource: EventSource as any } as any),
    hills: horizons.load, minElev: () => settings.get().minElev, log: () => log.get().log, stats: () => stats,
    onScene: (s) => { scene = s; painter?.scene(s); },
    onHorizon: (h, blocked, { dim }) => { ridge = [h, blocked, dim]; painter?.horizon(h, blocked, dim); },
  });
  const location = createLocation({ home: config.location, now: clock.now });

  const surfaces = createSurfaces({
    out: layouts(), engine, location, home: config.location, now: clock.now, skew: () => clock.now() - Date.now(),
    spotted: (p) => !!log.spotted(p),
    readPasses: () => fetch(apiUrl('/api/passes', origin), { signal: timeoutSignal(8000) }).then((r) => { if (!r.ok) throw new Error(`passes: ${r.status}`); return r.json(); }),
    store: { load: () => storage.get(partition(origin, 'next')), save: (t) => storage.set(partition(origin, 'next'), t) },
  });
  const alerts = createAlerts({ api, engine, location, home: config.location, now: clock.now, known: surfaces.known });

  // The place that was found is the place the engine stands at.
  function follow() {
    const { where } = location.get(), s = settings.get();
    const p = where.place;
    if (p.kind === 'finding') { if (!engine.standing()) return; } else engine.stand(pointOf(p), p.kind === 'home' ? s.eyeHome : s.eyeAway, { moving: where.fast.on });
    void paint();
  }
  // The sky's colours and stars: again when the minute or the place changes.
  let painted = '', painting = false;
  async function paint() {
    const w = location.get().where.place, l = engine.standing()?.location ?? (w.kind === 'home' ? config.location : null), t = clock.now();
    if (!l || painting) return;
    const key = `${Math.floor(t / 60000)} ${l.lat.toFixed(2)} ${l.lon.toFixed(2)}`;
    if (key === painted) return;
    painting = true;
    try { const h = await inBackground(heavens, t, l.lat, l.lon, cat); if (!closed) { painted = key; sky = h; painter?.heavens(h); } } finally { painting = false; }
  }
  const unsub = [
    location.subscribe(follow), settings.subscribe(() => { follow(); engine.tick(); }),
    engine.subscribe(() => void paint()),
  ];
  const readStats = () => api.readStats().then((s: any) => { stats = s; }).catch(() => {});
  const photos = createPhotos(photoStore);
  let connected = true;
  const net = Network.addNetworkStateListener((n) => {
    const on = n.isConnected !== false;
    engine.setNetwork(on);
    if (on && !connected) void log.load();
    connected = on;
  });
  const front = (s: string) => {
    if (s === 'active') { engine.setActive(true); surfaces.setActive(true); void log.load(); void readStats(); }
    else if (s === 'background') { surfaces.setActive(false); engine.setActive(false); } // 'inactive' is only a glance at something else
  };
  const app = AppState.addEventListener('change', front);
  engine.setActive(true);
  void location.start().then(follow);
  void log.load(); void readStats();

  return {
    origin, config, api, clock, engine, log, location, photos, alerts,
    stats: () => stats,
    attach(p: Painter | null) {
      painter = p;
      if (!p) return;
      if (sky) p.heavens(sky);
      if (ridge) p.horizon(...ridge);
      if (scene) p.scene(scene);
    },
    close() { closed = true; unsub.forEach((f) => f()); net.remove(); app.remove(); alerts.close(); surfaces.close(); engine.close(); location.close(); log.close(); },
  };
}
export type Session = Awaited<ReturnType<typeof openSession>>;
export const SessionContext = createContext<Session | null>(null);
export const useSession = () => useContext(SessionContext)!;
export const useEngine = () => { const { engine } = useSession(); return useSyncExternalStore(engine.subscribe, engine.get, engine.get); };
export const useLocation = () => { const { location } = useSession(); return useSyncExternalStore(location.subscribe, location.get, location.get); };
export const useLog = () => { const { log } = useSession(); return useSyncExternalStore(log.subscribe, log.get, log.get); };
