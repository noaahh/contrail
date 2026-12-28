import { knownAway, quick, seenPlace, type Point, type Where } from './place';
import type { Feed, Plane } from '../passes/cue';

// A tapped alert or home widget: a pass over home, opened wherever the phone is by now. At home it
// leads to Find. Anywhere else nothing is pointed at until you say what you want to see, and home's
// sky is only lent: the place you had comes back.
export type HomePass = {
  hex: string; name: string; callsign: string | null; startAt: number; bestAt: number; endAt: number;
  registration?: string | null; type?: string | null; airline?: string | null;
  origin?: string | null; destination?: string | null; originCity?: string | null; destinationCity?: string | null;
};
export type Alert = { id: string; pass: HomePass | null; before?: Where } & (
  | { state: 'checking' | 'offline' | 'ended' | 'other' | 'over' } // other: not this server's. over: no such pass any more
  | { state: 'ask' | 'locating' | 'nowhere' | 'absent' | 'lost' }  // absent: not in the sky here. lost: nor over home
  | { state: 'looking'; at: 'home' | 'here' }
  | { state: 'preview'; found: boolean }                           // home's sky, from somewhere else
  | { state: 'found'; plane: string; find: boolean });             // for the screen to take over, with done()

const ID = /^[\w-]{1,64}$/, OURS = /^[0-9a-f~]{1,10}\.[A-Z0-9]{0,10}\.[0-9a-z]{6,10}$/i; // the server's ids; an encounter of this app
// contrail://find?pass=ID, or the same inside Expo Go. undefined: another link. null: no id to go by.
export function linkOf(url: string | null | undefined): string | null | undefined {
  const m = /^(?:contrail:\/\/\/?|exps?:\/\/[^?#]*\/--\/)find\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url ?? '');
  if (!m) return undefined;
  const raw = /(?:^|&)pass=([^&]*)/.exec(m[1] ?? '')?.[1];
  let id: string;
  try { id = decodeURIComponent(raw ?? ''); } catch { return null; }
  return ID.test(id) || OURS.test(id) ? id : null;
}
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
export function readPass(v: any): HomePass | null {
  const hex = text(v?.hex, 10)?.toLowerCase();
  if (!hex || ![v.startAt, v.bestAt, v.endAt].every(Number.isFinite)) return null;
  return {
    hex, name: text(v.name, 80) ?? text(v.callsign, 10) ?? 'This plane', callsign: text(v.callsign, 10),
    registration: text(v.registration, 16), type: text(v.type, 8), airline: text(v.airline, 80),
    origin: text(v.origin, 8), destination: text(v.destination, 8), originCity: text(v.originCity, 80), destinationCity: text(v.destinationCity, 80),
    startAt: v.startAt, bestAt: v.bestAt, endAt: v.endAt,
  };
}
const SAME_MS = 10 * 60000, LOCATE_MS = 6000, ASK_MS = 12000, LOOK_MS = 20000;
// The very pass, not the aircraft's next flight.
export const samePass = (p: HomePass, x: Plane, now: number) => p.hex === x.hex && now <= p.endAt + SAME_MS && (x.opening ? Math.abs(x.opening.at - p.startAt) <= SAME_MS : now >= p.startAt - SAME_MS);

export function createAlerts({ api, engine, location, home, now, known }: {
  api: { readAlert(id: string): Promise<any> };
  engine: { get(): { feed: Feed; seen: boolean; at: { atHome: boolean } }; match(hex: string, callsign: string | null): Plane | null; resolve(id: string): string | null; subscribe(fn: () => void): () => void };
  location: { get(): { where: Where; access: { status: string } }; useMine(keep?: boolean): Promise<{ status: string }>; useHome(keep: boolean): void; atHome(): void; restore(w: Where): void };
  home: Point; now: () => number;
  known?: (id: string) => HomePass | null; // what a widget showed, kept on this phone
}) {
  let s: Alert | null = null, turn = 0, until = 0, timer: ReturnType<typeof setInterval> | undefined, stop = () => {};
  const subs = new Set<() => void>();
  function set(next: Alert | null) {
    s = next;
    clearInterval(timer); stop(); stop = () => {};
    if (next && ['checking', 'locating', 'looking', 'preview'].includes(next.state)) { timer = setInterval(step, 500); stop = engine.subscribe(step); }
    subs.forEach((fn) => fn());
  }
  const w = () => location.get().where;
  // Somewhere the phone has just been seen to be, and slowly enough to point at anything.
  const atHome = () => !w().fast.on && w().place.kind === 'home' && !knownAway(w(), home) && seenPlace(w(), home, now())?.kind === 'home';
  const go = (at: 'home' | 'here') => { until = now() + LOOK_MS; set({ id: s!.id, pass: s!.pass, state: 'looking', at }); };

  function step() {
    const t = now(), p = s?.pass;
    if (!s) return;
    if (s.state === 'checking') {
      if (!p) { // an encounter of this app's own: a Live Activity, only as good as the feed
        if (!OURS.test(s.id)) return;
        const plane = engine.resolve(s.id), e = engine.get();
        if (plane) set({ ...s, state: 'found', plane, find: true } as Alert);
        else if (e.feed.state === 'offline') set({ ...s, state: 'offline' } as Alert);
        else if (e.seen || t > until) set({ ...s, state: 'over' } as Alert);
        return;
      }
      if (atHome()) return go('home');
      const settled = seenPlace(w(), home, t) != null;
      if (settled || location.get().access.status !== 'granted' || w().place.kind === 'picked' || t > until) set({ ...s, state: 'ask' } as Alert);
      return;
    }
    if (s.state === 'locating') {
      if (atHome()) go('home'); else if (w().place.kind === 'here') go('here'); else if (t > until || w().unsure) set({ ...s, state: 'nowhere' } as Alert);
      return;
    }
    // You chose another place yourself: nothing to give back.
    if (s.state === 'preview' && w().place.kind !== 'home') return set(null);
    if (s.state === 'preview' && s.found) return;
    if ((s.state !== 'looking' && s.state !== 'preview') || !p) return;
    if (t > p.endAt) return end();
    const here = s.state === 'looking' && s.at === 'here', x = here || engine.get().at.atHome ? engine.match(p.hex, p.callsign) : null;
    if (x && x.lostAt == null && samePass(p, x, t) && (x.inView || x.opening)) {
      if (s.state === 'preview') { shown = x.id; return set({ ...s, found: true }); }
      return set({ ...s, state: 'found', plane: x.id, find: !here } as Alert);
    }
    if (t > until) { if (engine.get().feed.state !== 'live') { back(); set({ id: s!.id, pass: p, state: 'offline' }); } else if (here) set({ ...s, state: 'absent' } as Alert); else end('lost'); }
  }
  let shown: string | null = null;
  // The place from before the preview, with what the phone has learnt about itself since.
  function back() { const b = s?.before; if (b) location.restore({ ...b, fix: w().fix, held: w().held, trail: w().trail, fast: w().fast }); }
  function end(state: 'ended' | 'lost' = 'ended') { const { id, pass } = s!; back(); set({ id, pass, state }); }

  async function open(id: string | null) {
    const mine = ++turn;
    if (s) back();
    until = now() + LOCATE_MS;
    if (!id) return set({ id: '', pass: null, state: 'over' });
    set({ id, pass: null, state: 'checking' });
    if (OURS.test(id)) { until = now() + LOOK_MS; return step(); }
    let pass = known?.(id) ?? null;
    if (!pass && id.startsWith('w-')) return set({ id, pass, state: 'over' }); // a widget's own, from longer ago
    if (!pass) {
      try { pass = readPass(await api.readAlert(id)); } catch (e: any) { if (mine === turn) set({ id, pass: null, state: e?.status === 404 ? 'other' : 'offline' }); return; }
      if (mine !== turn) return;
      if (!pass) return set({ id, pass, state: 'over' });
    }
    if (pass.endAt <= now()) return set({ id, pass, state: 'ended' });
    until = now() + LOCATE_MS;
    set({ id, pass, state: 'checking' });
    step();
  }
  return {
    get: () => s,
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
    open, step, retry: () => open(s?.id || null),
    shown: () => shown, // the plane a preview was opened for, once it is there
    done() { turn++; back(); set(null); },
    showHome() {
      if (!s?.pass) return;
      const before = w();
      shown = null; until = now() + LOOK_MS;
      if (before.place.kind !== 'home') location.useHome(false);
      set({ id: s.id, pass: s.pass, state: 'preview', found: false, before });
      step();
    },
    // From a tap: iOS may ask. Moving quickly the place is known already, and no question changes that.
    async checkHere() {
      if (!s?.pass) return;
      const mine = ++turn;
      if (quick(w())) return go('here');
      set({ ...s, state: 'locating' } as Alert);
      const a = await location.useMine(true);
      if (mine !== turn || !s) return;
      if (a.status !== 'granted') return set({ ...s, state: 'nowhere' } as Alert);
      until = now() + ASK_MS;
      step();
    },
    imHome() { location.atHome(); go('home'); },
    look: () => go('here'), // at a point that was picked on the map
    close() { turn++; set(null); subs.clear(); },
  };
}
export type Alerts = ReturnType<typeof createAlerts>;
