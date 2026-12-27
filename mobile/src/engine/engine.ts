import { hiddenBy, flatHorizon, refractionLift } from '@core/horizon.js';
import { motion } from '@core/outside.js';
import { distance } from '@core/geo.js';
import { standing } from '@core/place.js';
import { closestApproach } from '@core/predict.js';
import { azOf, elOf } from '@core/projection.js';
import { recommend } from '@core/recommend.js';
import { sunPosition } from '@core/sun.js';
import { advance, createTracker, reckon, TURN_DEG_S } from '@core/tracker.js';
import type { ServerClock } from '../lib/clock';
import type { Point } from '../lib/place';
import type { Config } from '../lib/server';
import { feedState, type Feed, type Hills as HillsState, type Plane } from '../passes/cue';
import { createEncounters } from '../passes/encounter';
import type { Geoid, Hills, Horizon } from './horizon';

// The live sky around where you stand, apart from any screen: the feed, core's tracker, the hills
// and what is selected. Sky, map, Find and Identify all read this one. It runs on the JS thread
// once a second and with each update; in between, the UI thread moves the planes along (Scene).
export type ScenePlane = {
  id: string;
  p: number[]; v: number[];   // east, north, up as seen (with refraction), metres; and per second
  dist: number; from: number; to: number; // hidden (1) or not (0) now and in a second
  inView: boolean; high: number; // how much of a trail it leaves, 0 to 1
  trail: number[];            // east, north, up of where it has been, newest first
};
export type Scene = {
  t: number;                  // server ms of `p`
  until: number;              // planes stand still after this: the feed has gone quiet
  dim: boolean; planes: ScenePlane[];
  ahead: { t: number; pts: number[] } | null; // the selected plane's way, every AHEAD_S seconds
  opening: { id: string; dir: number[]; at: number } | null;
};
export const AHEAD_S = 6, AHEAD_MAX_S = 300;
export type MapPlane = { id: string; lat: number; lon: number; track: number; name: string; trail: [number, number][] };
export type EngineState = {
  feed: Feed; network: boolean; hills: HillsState; refreshing: boolean; busy: boolean; // busy: the server watches two other places
  now: number; seen: boolean;      // the server has answered for this place
  passes: Plane[]; others: Plane[]; // coming over, soonest first; everything else you could see now
  unclear: Plane[];                // coming over, but nobody can say when it will be in view
  featured: Plane | null; selected: Plane | null; pinned: Plane | null;
  absent: Plane | null; // was chosen before you changed place, and is not in the sky there
  aircraft: number; sunAlt: number; location: Config['location']; at: Standing['where']; airports: any[]; sources: any[];
};
export type Standing = Config & { where: { atHome: boolean; away: boolean; dist: number }; query: Point | null };
type Tracker = ReturnType<typeof createTracker>;
type Raw = any;

const TICK_MS = 1000, ANCHOR_M = 100, REBUILD_MS = 20000, VISIBLE_KM = 60, TRAIL_S = 100;

export function createEngine(deps: {
  config: Config; geoid: Geoid; clock: ServerClock;
  watch: (o: { signal: AbortSignal; place: Point | null; isActive: () => boolean; onActiveChange: (fn: () => void) => () => void; onData: (s: any) => void; onError: (e: any) => void }) => void;
  hills: (l: Config['location'], source: Config['elevation'], signal: AbortSignal) => Promise<Hills>;
  minElev: () => number; log: () => any[]; stats: () => any;
  onScene?: (s: Scene) => void; onHorizon?: (h: Horizon, blocked: Config['blocked'], state: { dim: boolean }) => void;
}) {
  const { config, geoid, clock } = deps;
  let tracker: Tracker | null = null, here: Standing | null = null, last: Raw | null = null, gen = 0;
  let encounters = createEncounters();
  let active = false, network = true, since = clock.now(), goodAt: number | null = null, busy = false, moving = false;
  let hills: HillsState = 'loading', refreshing = false, drawn: Horizon | null = null, anchor: (Point & { eye: number; at: number }) | null = null, building: AbortController | null = null, retryHills: any;
  let stream: AbortController | null = null, streamKey = '';
  let wanted: Plane | null = null, absent: Plane | null = null; // the chosen plane, on the way to another feed
  let selected: string | null = null, pinned: string | null = null, pick: any = null, gaze: number[] | null = null;
  const held = new Map<string, Plane>();      // the last news of the planes in use
  let alive = new Map<string, Plane>();       // every plane worth a word right now
  const calm = new Map<string, { t: number; n: number }>(); // straight fixes in a row
  const metas = new Map<string, any>();       // GET /api/flight/:hex of the planes that were chosen
  const known = new Map<string, number | null>(); // passes: when each one's window closes
  const wakes = new Set<() => void>(), subs = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let state: EngineState = {
    feed: { state: 'starting', slow: false }, network, hills, refreshing, busy, now: since, seen: false, passes: [], others: [], unclear: [], featured: null, selected: null, pinned: null, absent: null,
    aircraft: 0, sunAlt: 0, location: config.location, at: { atHome: true, away: false, dist: 0 }, airports: config.airports, sources: [],
  };

  // --- where you stand ---
  // point: null is home. eye: metres, null as the server says. The same feed and its trails carry
  // over when the new place is watched by the same one, so a step on a walk is no new start.
  function stand(point: Point | null, eye: number | null, opts: { moving?: boolean } = {}) {
    const next = standing(config, point, eye as any) as Standing, l = next.location, was = here, slowed = moving && !opts.moving;
    moving = !!opts.moving;
    if (was && was.location.lat === l.lat && was.location.lon === l.lon && was.location.eyeHeightM === l.eyeHeightM && was.where.atHome === next.where.atHome) { if (slowed && hills !== 'ready') void build('keep'); return; }
    here = next;
    // The server watches in steps of a tenth of a degree (server/visits.js): inside one, stay connected.
    const key = next.query ? `${Math.round(next.query.lat * 10)},${Math.round(next.query.lon * 10)}` : 'home';
    const sameFeed = key === streamKey, old = tracker, t = clock.now();
    const eyeM = l.eyeHeightM;
    tracker = createTracker({ location: l, blocked: next.blocked, geoid } as any);
    if (sameFeed && last && old) {
      tracker.update(last, t);
      for (const p of tracker.planes.values() as Iterable<any>) { const q = (old.planes as Map<string, any>).get(p.hex); if (q) { p.trail = q.trail; p.corr = q.corr; p.turn = q.turn; p.fit = q.fit; p.fitKey = q.fitKey; } }
    }
    if (!sameFeed) { wanted = (selected && held.get(selected)) || wanted; if (wanted) selected = null; absent = null; last = null; goodAt = null; since = t; busy = false; encounters = createEncounters(); held.clear(); calm.clear(); known.clear(); pick = null; }
    const near = anchor && was && distance(anchor, l) < ANCHOR_M && anchor.eye === eyeM && hills === 'ready' && was.where.atHome === next.where.atHome;
    const ground = old ? old.ground : (l.alt ?? 0) + geoid.undulation(l.lat, l.lon);
    tracker.setHorizon((near ? old!.horizon : flatHorizon(eyeM)) as any, ground);
    if (!near) void build(was && distance(was.location, l) < 2000 ? 'keep' : 'drop');
    if (!sameFeed) connect(key);
    tick();
  }

  // --- the hills ---
  async function build(old: 'keep' | 'drop') {
    clearTimeout(retryHills);
    const l = here!.location, now = clock.now();
    if (moving) { hills = 'loading'; return publish(); }
    if (old === 'keep' && anchor && now - anchor.at < REBUILD_MS && building) { retryHills = setTimeout(() => void build('keep'), REBUILD_MS - (now - anchor.at)); return; }
    building?.abort();
    const mine = (building = new AbortController());
    anchor = { lat: l.lat, lon: l.lon, eye: l.eyeHeightM, at: now };
    hills = 'loading'; refreshing = old === 'keep' && !!drawn;
    if (refreshing) deps.onHorizon?.(drawn!, here!.blocked, { dim: true });
    else { drawn = null; deps.onHorizon?.(flatHorizon(l.eyeHeightM) as Horizon, here!.blocked, { dim: true }); }
    publish();
    try {
      const h = await deps.hills(l, config.elevation, mine.signal);
      if (mine !== building || mine.signal.aborted) return; // you have moved on
      hills = h.state; refreshing = false; drawn = h.horizon;
      tracker!.setHorizon(h.horizon as any, h.ground);
      deps.onHorizon?.(h.horizon, here!.blocked, { dim: false });
      tick();
    } catch { /* cancelled */ }
  }

  // --- the feed ---
  function connect(key: string) {
    streamKey = key;
    stream?.abort();
    const mine = (stream = new AbortController()), g = ++gen;
    deps.watch({
      signal: mine.signal, place: here!.query,
      isActive: () => active && network,
      onActiveChange: (fn) => { wakes.add(fn); return () => { wakes.delete(fn); }; },
      onData: (s) => {
        if (g !== gen) return;
        const was = clock.now();
        clock.heard(s.now);
        since += clock.now() - was; // taken by the phone's own clock, which may be minutes off
        busy = false; last = s;
        goodAt = Math.max(0, ...(s.sources ?? []).map((x: any) => x.at).filter(Number.isFinite)) || s.now;
        const t = clock.now();
        tracker!.update(s, t);
        for (const p of tracker!.planes.values() as Iterable<any>) {
          const c = calm.get(p.hex);
          if (!c || c.t !== p.fix.t) calm.set(p.hex, { t: p.fix.t, n: p.turn > TURN_DEG_S ? 0 : c ? c.n + 1 : 9 });
        }
        tick();
      },
      onError: (e) => { if (g === gen && e?.status === 503 && here?.query) { busy = true; publish(); } },
    });
  }
  const wake = () => { since = clock.now(); wakes.forEach((fn) => fn()); };

  // --- once a second ---
  function direction(p: any): { p: number[]; az: number; el: number; hidden: 'hill' | 'blocked' | null } {
    const hidden = hiddenBy(tracker!.horizon as any, here!.blocked, p.az, p.el, p.hd) as any;
    return { p: apparent(p.enu, p.hd), az: p.az, el: p.el, hidden };
  }
  function planeOf(p: any, row: any, t: number): Plane {
    if (metas.has(p.hex) && p.meta !== metas.get(p.hex)) tracker!.setMeta(p, metas.get(p.hex));
    const s = tracker!.snapshot(p.hex) as any, min = deps.minElev(), a = p.ac;
    const e = encounters.observe({ hex: p.hex, callsign: a.flight?.trim() || null }, t);
    const hidden = direction(p).hidden, w = p.win, turning = p.turn > TURN_DEG_S || (calm.get(p.hex)?.n ?? 9) < 2;
    let opening: Plane['opening'] = null;
    if (row?.window && w && w.start > t) opening = { at: w.start, bearing: w.startBearing, elevation: w.startElevation };
    if (row) known.set(e.id, w ? w.end : null);
    const cross = p.fix.known ? (closestApproach(tracker!.home, p.now) as any).t : null, r = s.route && s.route !== 'error' ? s.route : null;
    // The window's edges come from a simpler model: while it is open half a degree either way is no edge.
    const open = w && w.start <= t && w.end > t, inView = !hidden && p.el >= (known.has(e.id) || row ? min - (open ? 0.5 : 0) : 0);
    const fresh = goodAt == null || goodAt - p.fix.t <= 15000;
    return {
      id: e.id, hex: p.hex, name: s.name ?? 'Unknown aircraft', callsign: a.flight?.trim() || null, registration: s.registration ?? null, type: s.type ?? null,
      aircraft: s.aircraft ?? null, airline: s.airline ?? null,
      origin: r?.origin?.code ?? null, destination: r?.destination?.code ?? null, originCity: r?.origin?.city ?? null, destinationCity: r?.destination?.city ?? null,
      routeStatus: r ? 'ok' : s.route === 'error' ? 'error' : s.route === undefined && a.flight?.trim() ? 'pending' : 'none', progress: r?.progress ?? null, fit: r?.fit ?? null,
      now: { bearing: p.az, elevation: p.el, dist: p.dist }, hidden, inView, opening, closesAt: known.get(e.id) ?? null,
      pass: known.has(e.id), receding: cross != null && cross < -5, turning,
      motion: motion({ turning, nowElev: p.el, track: p.fix.known ? p.fix.track : null, from: p.az }) as string | null,
      fixAt: p.fix.t, lostAt: fresh ? null : p.fix.t, reason: pick?.hex === p.hex ? pick.reason : null,
      altFt: s.altFt, level: s.level, gs: s.gs ?? null, vs: s.vs ?? 0, vsKnown: !!s.vsKnown, track: s.track, source: s.source ?? null, squawk: s.squawk ?? null,
      manufacturer: s.manufacturer ?? null, photo: typeof s.photo === 'string' ? s.photo : null, metaStatus: s.metaStatus,
    };
  }

  function tick() {
    if (!tracker || !here) return;
    const t = clock.now(), l = here.location, feed = feedNow(t), sunAlt = sunPosition(t, l.lat, l.lon).altitude;
    const { all, passes: rows } = tracker.look(t, { minElev: deps.minElev(), sunAlt }) as any;
    const home = here.where.atHome;
    pick = recommend(rows.filter((r: any) => !r.turning), { stats: home ? deps.stats() : null, log: deps.log(), prev: pick } as any);
    const byHex = new Map(rows.map((r: any) => [r.hex, r])), list: Plane[] = [], gone = feed.state === 'offline';
    if (!gone) for (const { p } of all) {
      const row = byHex.get(p.hex), id = encounters.observe({ hex: p.hex, callsign: p.ac.flight?.trim() || null }, t).id;
      if (row || (wanted && p.hex === wanted.hex) || id === selected || id === pinned || (p.el > 0 && p.dist < VISIBLE_KM * 1000 * 2)) list.push(planeOf(p, row, t));
    }
    // Another place, the same flight: chosen again if it is in that sky too, never replaced.
    if (wanted && goodAt != null) { const p = list.find((x) => x.hex === wanted!.hex && x.callsign === wanted!.callsign); if (p) selected = p.id; else absent = wanted; wanted = null; }
    alive = new Map(list.map((p) => [p.id, p]));
    for (const id of [selected, pinned]) {
      if (!id) continue;
      const p = alive.get(id) ?? alive.get(encounters.resolve(id)?.id ?? '');
      if (p) held.set(id, { ...p, id });
      else { const h = held.get(id); if (h && h.lostAt == null) held.set(id, { ...h, lostAt: h.fixAt }); }
    }
    for (const id of held.keys()) if (id !== selected && id !== pinned) held.delete(id);
    const live = list.filter((p) => p.lostAt == null), soon = (p: Plane) => (p.inView ? 0 : p.opening?.at ?? Infinity);
    const passes = live.filter((p) => byHex.has(p.hex) && (p.inView || p.opening)).sort((a, b) => soon(a) - soon(b));
    const others = live.filter((p) => !passes.includes(p) && p.inView).sort((a, b) => a.now.dist - b.now.dist);
    const unclear = live.filter((p) => byHex.has(p.hex) && !p.inView && !p.opening && !p.receding && !(p.closesAt != null && p.closesAt <= t));
    const best = passes.find((p) => p.hex === pick?.hex && !p.turning) ?? passes.find((p) => !p.turning) ?? null;
    state = {
      feed, network, hills, refreshing, busy, now: t, seen: goodAt != null, passes, others, unclear,
      featured: home ? best : ahead(live) ?? best,
      selected: selected ? held.get(selected) ?? null : null, pinned: pinned ? held.get(pinned) ?? null : null, absent,
      aircraft: gone ? 0 : all.length, sunAlt, location: l, at: here.where, airports: here.where.away ? last?.airports ?? [] : last?.airports?.length ? last.airports : config.airports, sources: last?.sources ?? [],
    };
    subs.forEach((fn) => fn());
    deps.onScene?.(sceneAt(t, all, feed));
  }
  const feedNow = (t: number): Feed => feedState({ now: t, since, goodAt, network });
  const publish = () => { state = { ...state, network, hills, refreshing, busy, feed: feedNow(clock.now()) }; subs.forEach((fn) => fn()); };

  // Out on a walk the plane that matters is the one you are looking towards.
  function ahead(live: Plane[]): Plane | null {
    const seen = live.filter((p) => p.inView && p.now.dist < VISIBLE_KM * 1000);
    if (!gaze) return seen[0] ?? null;
    let best: Plane | null = null, most = -2;
    for (const p of seen) {
      const e = (p.now.elevation * Math.PI) / 180, a = (p.now.bearing * Math.PI) / 180;
      const c = Math.cos(e) * (Math.sin(a) * gaze[0] + Math.cos(a) * gaze[1]) + Math.sin(e) * gaze[2];
      if (c > most) { most = c; best = p; }
    }
    return best;
  }

  function sceneAt(t: number, all: any[], feed: Feed): Scene {
    const planes: ScenePlane[] = [];
    let way: Scene['ahead'] = null, opening: Scene['opening'] = null;
    const chosen = pinned ?? selected, h = chosen ? held.get(chosen) : null;
    if (feed.state !== 'offline') for (const { p } of all) {
      if (p.el < -1 || (goodAt != null && goodAt - p.fix.t > 15000)) continue;
      const id = encounters.observe({ hex: p.hex, callsign: p.ac.flight?.trim() || null }, t).id;
      const a = direction(p), dist = p.dist, el = p.el;
      tracker!.live(p, t + 1000);
      const b = direction(p);
      tracker!.live(p, t);
      const agl = p.now.alt - tracker!.ground, out = [...a.p];
      // Where it has been: the last stretch of the observed track, longer for high traffic.
      const cut = t - (agl > 7500 ? TRAIL_S : agl > 3000 ? 50 : 25) * 1000, { points, times } = p.trail;
      for (let i = points.length - 1, q = p.enu, qt = t; i >= 0; i--) {
        let v = points[i].v;
        const k = times[i] < cut ? (qt - cut) / Math.max(1, qt - times[i]) : 1;
        if (k < 1) v = [q[0] + (v[0] - q[0]) * k, q[1] + (v[1] - q[1]) * k, q[2] + (v[2] - q[2]) * k];
        out.push(...apparent(v, Math.hypot(v[0], v[1])));
        if (k < 1) break;
        q = points[i].v; qt = times[i];
      }
      const pid = h && h.hex === p.hex && h.lostAt == null && chosen ? chosen : id;
      planes.push({ id: pid, p: a.p, v: [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]], dist, from: a.hidden ? 1 : 0, to: b.hidden ? 1 : 0, inView: el > 0, high: agl > 7500 ? 0.55 : agl > 3000 ? 0.32 : 0.18, trail: out });
      if (pid === chosen && h && !h.turning && p.fix.known && feed.state === 'live') {
        const pts: number[] = [];
        for (let s = 0; s <= AHEAD_MAX_S; s += AHEAD_S) {
          const q = advance({ ...p.now, t }, s) as any;
          if (s > 120) q.alt = p.now.alt + p.fix.vs * 120;
          const v = tracker!.toEnu(q.lat, q.lon, q.alt, undefined as any) as number[];
          pts.push(...apparent(v, Math.hypot(v[0], v[1])));
        }
        way = { t, pts };
        if (h.opening) { const e = (h.opening.elevation * Math.PI) / 180, z = (h.opening.bearing * Math.PI) / 180; opening = { id: chosen, at: h.opening.at, dir: [Math.sin(z) * Math.cos(e), Math.cos(z) * Math.cos(e), Math.sin(e)] }; }
      }
    }
    return { t, until: feed.state === 'delayed' ? feed.at + 15000 : Infinity, dim: feed.state === 'delayed', planes, ahead: way, opening };
  }

  return {
    get: () => state,
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
    stand, tick,
    setActive(on: boolean) {
      if (on === active) return;
      active = on;
      if (timer) { clearInterval(timer); timer = null; }
      if (on) timer = setInterval(tick, TICK_MS);
      wake(); if (on) tick();
    },
    setNetwork(on: boolean) { if (on !== network) { network = on; wake(); publish(); } },
    retry() { busy = false; wake(); if (here && (hills === 'flat' || hills === 'loading')) void build('drop'); publish(); },
    select(id: string | null) { selected = id; wanted = absent = null; if (id) keep(id); tick(); },
    pin(id: string | null) { pinned = id; if (id) keep(id); tick(); },
    setMeta(hex: string, m: any) { metas.set(hex, m); tick(); },
    setGaze(dir: number[]) { gaze = dir; },
    // What a link stands for now: the id of the live plane, or null when that pass is over.
    resolve: (id: string) => encounters.resolve(id)?.id ?? null,
    find: (id: string): Plane | null => alive.get(id) ?? held.get(id) ?? null,
    // The same only while there is fresh news of it.
    live: (id: string): Plane | null => { const p = alive.get(id); return p && p.lostAt == null ? p : null; },
    // The plane of an alert (GET /api/alerts/:id), by aircraft and flight.
    match(hex: string, callsign: string | null): Plane | null {
      const p = [...state.passes, ...state.others, ...(state.selected ? [state.selected] : [])].find((x) => x.hex === hex.toLowerCase());
      return p && (!callsign || !p.callsign || p.callsign === callsign) ? p : null;
    },
    // For the map: every plane in coverage, hidden ones too.
    onMap(t = clock.now()): MapPlane[] {
      if (!tracker || state.feed.state === 'offline') return [];
      const out: MapPlane[] = [];
      for (const p of tracker.planes.values() as Iterable<any>) {
        const q = reckon(p.fix, state.feed.state === 'delayed' ? Math.min(t, state.feed.at + 15000) : t) as any, id = encounters.observe({ hex: p.hex, callsign: p.ac.flight?.trim() || null }, t).id;
        const mine = id === selected, cut = t - (mine ? 180000 : 60000), trail: [number, number][] = [[q.lon, q.lat]];
        for (let i = p.trail.points.length - 1; i >= 0; i--) {
          const a = p.trail.points[i], at = p.trail.times[i];
          if (at < cut) { const [lon, lat] = trail[trail.length - 1], prev = p.trail.times[i + 1] ?? t, k = (prev - cut) / Math.max(1, prev - at); trail.push([lon + (a.lon - lon) * k, lat + (a.lat - lat) * k]); break; }
          trail.push([a.lon, a.lat]);
        }
        out.push({ id, lat: q.lat, lon: q.lon, track: p.fix.known ? p.fix.track : 0, name: p.name ?? '', trail });
      }
      return out;
    },
    standing: () => here,
    close() { active = false; if (timer) clearInterval(timer); clearTimeout(retryHills); stream?.abort(); building?.abort(); subs.clear(); },
  };
  function keep(id: string) { const p = alive.get(id); if (p) held.set(id, p); }
}
export type Engine = ReturnType<typeof createEngine>;

// A direction as the eye sees it: raised by refraction, as the hills are.
function apparent(v: number[], hd: number): number[] {
  if (hd < 1) return [v[0], v[1], v[2]];
  const e = ((elOf(v[0], v[1], v[2]) + refractionLift(hd)) * Math.PI) / 180;
  return [v[0], v[1], hd * Math.tan(e)];
}
export const bearingOf = (d: number[]) => azOf(d[0], d[1]);
