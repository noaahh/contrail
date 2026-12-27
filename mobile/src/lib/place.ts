import { distance } from '@core/geo.js';
import { cleanPlace } from '@core/seen-place.js';

// Where you are looking from. Home is the server's own station, with its exact point, height and
// blocked sectors; anywhere else is a point. By itself the app takes home on the balcony and the
// phone's position out on a walk; choosing one yourself holds until you ask for the phone again.
// All of it is here, as one state and what can happen to it; src/lib/where.ts feeds it from iOS and
// core/place.js standing() turns the answer into a scene (null: home).
export type Point = { lat: number; lon: number };
export type Fix = Point & { accuracy: number; at: number; speed?: number | null; reduced?: boolean };
export type Resolved =
  | { kind: 'finding' }
  | { kind: 'home'; why: 'fix' | 'chosen' | 'fallback' | 'off'; approximate: boolean }
  | { kind: 'here'; point: Point; accuracy: number; approximate: boolean }
  | { kind: 'picked'; point: Point };
export type Where = {
  mode: 'auto' | 'home' | 'picked';
  place: Resolved;
  picked: Point | null;
  fix: Fix | null;          // the last good one
  held: number;             // until when iOS stood by it: it only reports a move, not a stay
  leaving: number | null;   // the first of the fixes that say you left home
  movedAt: number;          // when the point last moved
  unsure: Fix | null;       // a coarse fix waiting for "Use it anyway"
  offer: Point | null;      // the phone was found while you were using home: "Show here"
  startedAt: number;
  fast: { since: number | null; slow: number | null; on: boolean };
  trail: Fix[];             // the last 20 s, for `walking`
};

export const HOME_IN_M = 100, HOME_OUT_M = 160, LEAVE_MS = 3000;
export const GOOD_M = 100, PREVIEW_M = 200, WALK_M = 50, STEP_M = 25, STEP_MS = 5000;
const AGE_MS = 15000, WAIT_MS = 8000, STALE_MS = 60000;
const FAST = 8, SLOW = 4, FAST_MS = 10000, FAST_STEP_MS = 10000;

export const newWhere = (mode: Where['mode'], now: number, allowed: boolean): Where => ({
  mode, picked: null, fix: null, held: -Infinity, leaving: null, movedAt: -Infinity, unsure: null, offer: null, startedAt: now, trail: [],
  fast: { since: null, slow: null, on: false },
  place: mode === 'home' ? { kind: 'home', why: 'chosen', approximate: false } : allowed ? { kind: 'finding' } : { kind: 'home', why: 'off', approximate: false },
});

const finite = (f: Fix) => Number.isFinite(f.lat) && Number.isFinite(f.lon) && Math.abs(f.lat) <= 90 && Math.abs(f.lon) <= 180 && f.accuracy > 0 && Number.isFinite(f.accuracy);
const round = (p: Point): Point => ({ lat: Math.round(p.lat * 1e5) / 1e5, lon: Math.round(p.lon * 1e5) / 1e5 });

// A fresh fix. home: the server's station. touching: someone is using the fallback view right now.
export function onFix(w: Where, f: Fix, home: Point, now: number, touching = false): Where {
  if (!finite(f) || now - f.at > AGE_MS) return w;
  const fast = speeding(w.fast, f), trail = [...w.trail.filter((t) => f.at - t.at < 20000), f];
  const s = { ...w, fast, trail };
  const d = distance(home, f), was = w.place;
  // Not sure enough to act on without asking: too vague, or it may just as well be home.
  if (f.reduced || f.accuracy > PREVIEW_M || (f.accuracy > GOOD_M && d - f.accuracy < HOME_IN_M)) {
    return w.mode === 'auto' && !w.fix && was.kind !== 'here' ? { ...s, unsure: f } : s;
  }
  if (w.mode !== 'auto') return { ...s, fix: f, unsure: null }; // shown on the map, moves nothing
  const at = (place: Resolved): Where => ({ ...s, place, fix: f, unsure: null, offer: null, leaving: null, movedAt: f.at });
  const good = f.accuracy <= GOOD_M;
  if (good && d < HOME_IN_M) return was.kind === 'home' && was.why === 'fix' ? { ...s, fix: f, unsure: null, leaving: null } : at({ kind: 'home', why: 'fix', approximate: false });
  // Home holds on until two fixes some seconds apart say otherwise: a balcony's fix jumps about.
  if (was.kind === 'home' && was.why === 'fix') {
    if (!good || d <= HOME_OUT_M) return { ...s, fix: f, leaving: good ? null : w.leaving };
    if (w.leaving == null) return { ...s, fix: f, leaving: f.at };
    if (f.at - w.leaving < LEAVE_MS) return { ...s, fix: f };
  }
  if (was.kind === 'home' && was.why === 'fallback' && touching) return { ...s, fix: f, offer: round(f) };
  if (was.kind === 'here') {
    // Walking: in steps, and only on a fix that is better than the step.
    const moved = distance(was.point, f), better = was.approximate && good;
    if (!better && (f.accuracy > WALK_M || moved < STEP_M || f.at - w.movedAt < (fast.on ? FAST_STEP_MS : STEP_MS))) return { ...s, fix: f };
  }
  return at({ kind: 'here', point: round(f), accuracy: f.accuracy, approximate: !good });
}
function speeding(f: Where['fast'], fix: Fix): Where['fast'] {
  const v = fix.speed ?? -1;
  if (v < 0) return f;
  if (!f.on) { const since = v > FAST ? f.since ?? fix.at : null; return { since, slow: null, on: since != null && fix.at - since >= FAST_MS }; }
  const slow = v < SLOW ? f.slow ?? fix.at : null;
  return slow != null && fix.at - slow >= FAST_MS ? { since: null, slow: null, on: false } : { ...f, slow };
}

// No fix yet: home is shown after a while, and gives way to the first good fix.
export const onTime = (w: Where, now: number): Where =>
  w.mode === 'auto' && w.place.kind === 'finding' && !w.unsure && now - w.startedAt >= WAIT_MS ? { ...w, place: { kind: 'home', why: 'fallback', approximate: false } } : w;
export const chooseHome = (w: Where): Where => ({ ...w, mode: 'home', picked: null, unsure: null, offer: null, leaving: null, place: { kind: 'home', why: 'chosen', approximate: false } });
export const choosePoint = (w: Where, p: Point): Where => ({ ...w, mode: 'picked', picked: round(p), unsure: null, offer: null, leaving: null, place: { kind: 'picked', point: round(p) } });
// "Use my location": back to the phone, from its last fix if that is still good.
export function chooseHere(w: Where, home: Point, now: number, allowed: boolean): Where {
  const s: Where = { ...newWhere('auto', now, allowed), fast: w.fast, trail: w.trail };
  return allowed && w.fix ? onFix(s, w.fix, home, now) : s;
}
export function useAnyway(w: Where, home: Point): Where {
  const f = w.unsure;
  if (!f) return w;
  const place: Resolved = distance(home, f) < HOME_IN_M ? { kind: 'home', why: 'fallback', approximate: true } : { kind: 'here', point: round(f), accuracy: f.accuracy, approximate: true };
  return { ...w, unsure: null, fix: f, movedAt: f.at, place };
}
export const showHere = (w: Where): Where => (w.offer && w.fix ? { ...w, offer: null, place: { kind: 'here', point: w.offer, accuracy: w.fix.accuracy, approximate: false }, movedAt: w.fix.at } : w);

// --- what follows from it ----------------------------------------------------------------------
export const pointOf = (p: Resolved): Point | null => (p.kind === 'here' || p.kind === 'picked' ? p.point : null);
const km = (m: number) => (m < 1000 ? `${Math.round(m / 100) * 100 || 100} m` : m < 10000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`);
export function label(w: Where, home: Point): { text: string; short: string; icon: 'home' | 'here' | 'picked' | 'finding' } {
  const p = w.place;
  if (p.kind === 'finding') return { text: 'Finding you…', short: 'Finding you…', icon: 'finding' };
  if (p.kind === 'home') {
    const short = p.approximate ? 'Home · approximate' : p.why === 'chosen' && knownAway(w, home) ? 'Home · fixed' : 'Home';
    return { text: short, short, icon: 'home' };
  }
  const short = p.kind === 'picked' ? 'Picked' : p.approximate ? 'Here · approximate' : 'Here';
  return { text: p.kind === 'here' && p.approximate ? short : `${short} · ${km(distance(home, p.point))} from home`, short, icon: p.kind === 'picked' ? 'picked' : 'here' };
}
export const knownAway = (w: Where, home: Point) => !!w.fix && distance(home, w.fix) > HOME_OUT_M;
export const knownHome = (w: Where) => w.place.kind === 'home' && w.place.why === 'fix';
// Whether directions may be pointed at from here: a preview is only for looking.
// 'ask': home was chosen without a position to check it against, so "I'm at home" has to be said.
export function pointing(w: Where, home: Point): 'yes' | 'ask' | 'no' {
  const p = w.place;
  if (p.kind === 'here') return p.approximate || w.fast.on ? 'no' : 'yes';
  if (p.kind !== 'home' || p.approximate) return 'no';
  return p.why === 'fix' ? 'yes' : !w.fix ? 'ask' : knownAway(w, home) ? 'no' : 'yes';
}
// Too fast to point at anything from Here. Asked before `pointing`: no location setup changes it.
export const quick = (w: Where) => w.fast.on && w.place.kind === 'here';
// The phone went quiet away from home: its last place stays, but nothing may be guided from it.
export const lostFix = (w: Where, now: number) => w.mode === 'auto' && w.place.kind === 'here' && !!w.fix && now - Math.max(w.fix.at, w.held) > STALE_MS;
export const walking = (w: Where) => {
  const last = w.trail[w.trail.length - 1];
  return !!last && ((last.speed ?? 0) > 1.5 || w.trail.some((t) => distance(t, last) > STEP_M));
};

// Where a sighting was made, as the logbook keeps it: only from a position that is sure and fresh,
// never from a viewpoint that was picked. null: not known. Rounded by core/seen-place.js.
export type SeenPlace = { kind: 'home' } | { kind: 'away'; lat: number; lon: number };
export function seenPlace(w: Where, home: Point, now: number): SeenPlace | null {
  const f = w.fix;
  if (!f || f.reduced || f.accuracy > GOOD_M || now - Math.max(f.at, w.held) > AGE_MS || w.place.kind === 'picked' || w.place.kind === 'finding') return null;
  if (w.place.kind === 'home') return distance(home, f) <= HOME_OUT_M ? { kind: 'home' } : null;
  return cleanPlace({ kind: 'away', lat: f.lat, lon: f.lon }) as SeenPlace | null;
}
