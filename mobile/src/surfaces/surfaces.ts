import type { HomePass } from '../lib/alert';
import { pointOf, type Point, type Where } from '../lib/place';
import type { EngineState } from '../engine/engine';
import { activityOf, changed, mayStart, movedAway, nextFrom, nextOf, sameNext, timelineOf, UNCONFIGURED, widgetId, type ActivityProps, type Entry, type NextPass, type Snapshot, type WidgetProps } from './words';

// Keeps the Live Activity and the widgets in step with the app while it is in front. In the
// background neither is touched: both then only say what was known, and when.
type Live = { getId(): string; update(p: ActivityProps, stale?: Date): Promise<void>; end(how?: 'immediate'): Promise<void> };
export type Outlets = {
  FindActivity: { start(p: ActivityProps, url?: string, stale?: Date): Live; getInstances(): Live[] };
  NextPass: { updateTimeline(e: { date: Date; props: WidgetProps }[]): void };
};
const PAUSE_MS = 15000, REFRESH_MS = 5 * 60000, ASK_MS = 2 * 60000, AGAIN_MS = 10000, FRESH_MS = 15 * 60000;

export function createSurfaces({ out, engine, location, home, now, skew, spotted, readPasses, store }: {
  out: Outlets | null;
  engine: { get(): EngineState; subscribe(fn: () => void): () => void };
  location: { get(): { where: Where } }; home: Point; now: () => number;
  skew: () => number;                                   // server time minus this phone's: the system counts on its own clock
  spotted: (p: { hex: string; callsign: string | null }) => boolean;
  readPasses: () => Promise<any>;                       // GET /api/passes: home, whoever asks from wherever
  store: { load(): string | null; save(t: string): void };
}) {
  const quiet = (what: string, f: () => unknown) => { try { const r = f(); if (r instanceof Promise) r.catch((e) => console.warn(what, e)); } catch (e) { console.warn(what, e); } };
  const local = (ms: number) => new Date(ms - skew());
  // --- Live Activity: one, for the plane Find is after ---
  let live: { it: Live; props: ActivityProps; from: Point | null } | null = null, forPlane: string | null = null, tried = false;
  // Any that is not this one is from an earlier launch, and nobody would end it.
  const sweep = () => quiet('activity', () => { for (const x of out!.FindActivity.getInstances()) if (x.getId() !== live?.it.getId()) quiet('activity', () => x.end('immediate')); });
  function finish() { const x = live; live = null; if (x) quiet('activity', () => x.it.end('immediate')); }
  const shift = (a: ActivityProps): ActivityProps => ({ ...a, from: a.from - skew(), at: a.at - skew() });
  function activity(e: EngineState) {
    const plane = e.pinned, id = plane?.id ?? null, { where } = location.get();
    if (id !== forPlane) { finish(); forPlane = id; tried = false; }
    if (!plane && !live) return;
    const a = activityOf({ plane, now: e.now, feed: e.feed, hills: e.hills, where, home, spotted: !!plane && spotted(plane) });
    if (live) {
      if (a === 'end' || movedAway(live.from, where, home)) return finish();
      if (typeof a === 'object' && changed(live.props, a)) { live.props = a; const { it } = live; quiet('activity', () => it.update(shift(a), local(a.at))); }
    } else if (!tried && mayStart(a, where, e.now)) {
      tried = true; // once for each Find: taken off the lock screen it stays off
      quiet('activity', () => { live = { it: out!.FindActivity.start(shift(a), `contrail://find?pass=${encodeURIComponent(plane!.id)}`, local(a.at)), props: a, from: pointOf(where.place) ?? home }; });
    }
  }

  // --- widgets: home only, never what is above you somewhere else ---
  let last: Snapshot | null = null, wrote = -Infinity, asked = -Infinity, asking = false, kept: NextPass | null = null, active = true;
  try { kept = JSON.parse(store.load() ?? 'null'); } catch { /* from an older version */ }
  function write(s: Snapshot, force = false) {
    if (last && !force && s.at - wrote < (sameNext(last, s) ? REFRESH_MS : PAUSE_MS)) return;
    last = s; wrote = s.at;
    if (s.next) { kept = s.next; quiet('widget', () => store.save(JSON.stringify(kept))); }
    if (out) quiet('widget', () => out.NextPass.updateTimeline(timelineOf(s).map((x: Entry) => ({ date: local(x.at), props: x.props }))));
  }
  const snapshot = (e: EngineState): Snapshot | null => (!e.at.atHome || !e.seen ? null : e.feed.state === 'live' && e.hills !== 'loading' ? { at: e.now, state: 'live', next: nextOf(e.passes, e.now) }
    : e.feed.state === 'offline' && e.feed.at != null ? { at: e.feed.at, state: 'offline', next: null } : null);
  // Away: the server is asked about home instead. An older one cannot say, then the widget sends you to the app.
  async function ask() {
    if (asking) return;
    asking = true; asked = now();
    let s: Snapshot;
    try {
      const r = await readPasses();
      if (!Number.isFinite(r?.now) || !Array.isArray(r.passes)) throw new Error('passes: unexpected answer');
      // It starts watching when asked, so the first answer may be empty.
      if (!r.passes.length && !last?.next && asked - (last?.at ?? -Infinity) > ASK_MS) asked = now() - ASK_MS + AGAIN_MS;
      s = { at: r.now, state: 'live', next: nextFrom(r) };
    } catch { s = { at: now(), state: 'elsewhere', next: null }; }
    asking = false;
    if (engine.get().at.atHome) return; // back home meanwhile
    if (s.state === 'elsewhere' && last?.state === 'live' && now() - last.at < FRESH_MS) return;
    write(s);
  }
  function step() {
    if (!active) return;
    const e = engine.get();
    if (!out) return;
    activity(e);
    const s = snapshot(e);
    if (s) write(s); else if (!e.at.atHome && e.seen && now() - asked >= ASK_MS) void ask();
  }
  if (out) sweep();
  const stop = engine.subscribe(step);
  return {
    step,
    // Leaving the app: the widget gets the last word on home. Coming back: nothing old stays up.
    setActive(on: boolean) { if (on === active) return; if (!on) { const s = out && snapshot(engine.get()); if (s) write(s, true); } active = on; if (on && out) { sweep(); step(); } },
    known: (id: string): HomePass | null => (kept && widgetId(kept) === id ? kept : null),
    close() { stop(); finish(); },
  };
}
// Before there is a server.
export const unconfigured = (out: Outlets | null) => { try { out?.NextPass.updateTimeline([{ date: new Date(), props: UNCONFIGURED }]); } catch (e) { console.warn('widget', e); } };
