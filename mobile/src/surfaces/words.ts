import { height } from '@core/words.js';
import { distance } from '@core/geo.js';
import { cities, cap, compass, hhmm, NEAR_MS, overhead, sector } from '../passes/words';
import { cueOf, verified, type Feed, type Hills, type Plane } from '../passes/cue';
import { lostFix, pointing, walking, type Point, type Where } from '../lib/place';
import type { HomePass } from '../lib/alert';
import { direction } from '@core/words.js';

// What the Live Activity and the widgets show: words and absolute times, decided here and handed
// over whole. Neither ever gets coordinates, and neither claims more than "estimated".
type Aim = { at: number; bearing: number; elevation: number };
const where = (w: Aim) => (overhead(w) ? 'Almost straight overhead' : `${cap(direction(w.bearing))} · ${height(w.elevation, true)}`);
const short = (w: Aim) => (overhead(w) ? 'Overhead' : compass(w.bearing));

// --- Live Activity -----------------------------------------------------------------------------
export type ActivityProps = { home: boolean; name: string; where: string; short: string; from: number; at: number; time: string; note: string };
export type Watching = {
  plane: Plane | null; now: number; feed: Feed; hills: Hills; // plane: what Find is after, null when it is not
  where: Where; home: Point; spotted: boolean;
};
// While one is up: its new content, 'keep' when nothing can be said right now, 'end' when it is over.
export function activityOf({ plane: p, now, feed, hills, where: w, home, spotted }: Watching): ActivityProps | 'keep' | 'end' {
  if (!p || spotted || feed.state === 'offline' || p.lostAt != null || p.turning || pointing(w, home) !== 'yes' || lostFix(w, now)) return 'end';
  if (feed.state !== 'live' || !verified(hills)) return 'keep';
  const c = cueOf(p, { now, feed, hills }), o = p.opening;
  if (!o || o.at <= now || (c.kind !== 'forecast' && c.kind !== 'hidden')) return 'end';
  const here = w.place.kind === 'here';
  return { home: !here, name: p.name, where: where(o), short: short(o), from: now, at: Math.round(o.at), time: hhmm(o.at), note: here ? `From your position at ${hhmm(now)}` : '' };
}
// Only for someone standing still, close to the time, with a plane that is flying straight.
export const mayStart = (a: ActivityProps | 'keep' | 'end', w: Where, now: number): a is ActivityProps => typeof a === 'object' && a.at - now <= NEAR_MS && !walking(w) && !w.fast.on;
export const changed = (was: ActivityProps, a: ActivityProps) => was.short !== a.short || Math.abs(was.at - a.at) >= 30000;
export const MOVED_M = 100;
export const movedAway = (from: Point | null, w: Where, home: Point) => { const at = w.place.kind === 'here' ? w.place.point : w.place.kind === 'home' ? home : null; return !from || !at || distance(from, at) >= MOVED_M; };

// --- widgets -----------------------------------------------------------------------------------
// The next pass over home as last known, or why there is none.
export type NextPass = HomePass & { aim: Aim; route: string | null };
export type Snapshot = { at: number; state: 'live' | 'offline' | 'elsewhere'; next: NextPass | null };
export type WidgetProps = { kind: 'pass' | 'words'; title: string; line: string; time: string; where: string; short: string; route: string; asOf: string; inline: string; rect: string; url: string };
export type Entry = { at: number; props: WidgetProps };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], STALE_MS = 30 * 60000, HOME = 'contrail://';
const midnight = (ms: number, days = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime(); };
// With the day once it is not the same one any more.
const clock = (ms: number, seen: number) => `${midnight(ms) === midnight(seen) ? '' : `${DAYS[new Date(ms).getDay()]} `}${hhmm(ms)}`;
export const widgetId = (p: { hex: string; callsign: string | null }) => `w-${p.hex.replace(/[^\w]/g, '_')}-${(p.callsign ?? '').replace(/[^\w]/g, '')}`;

const words = (title: string, line = '', url = HOME): WidgetProps => ({ kind: 'words', title, line, time: '', where: '', short: '', route: '', asOf: '', inline: title, rect: title, url });
export const UNCONFIGURED = words('Connect Contrail');

// What the widget says from now on by itself, until the app speaks to it again.
export function timelineOf(s: Snapshot): Entry[] {
  const t = s.at, later = midnight(t, 1);
  const last = (from: number): Entry[] => [
    { at: from, props: words('Open Contrail', `Updated ${clock(t, from)}`) },
    ...(from < later ? [{ at: later, props: words('Open Contrail', `Updated ${clock(t, later)}`) }] : []),
  ];
  if (s.state === 'offline') return [{ at: t, props: words(`Offline · ${hhmm(t)}`) }, { at: later, props: words(`Offline · ${clock(t, later)}`) }];
  if (s.state === 'elsewhere') return [{ at: t, props: words('Check home sky') }];
  const n = s.next;
  if (!n) return [{ at: t, props: words('No passes forecast', `As of ${hhmm(t)}`) }, { at: t + STALE_MS, props: words('Open to refresh', `As of ${clock(t, t + STALE_MS)}`) }];
  const url = `${HOME}find?pass=${encodeURIComponent(widgetId(n))}`, far = n.aim.at - t > NEAR_MS, time = clock(n.aim.at, t), w = where(n.aim), about = far ? `Around ${time}` : time;
  const tight = overhead(n.aim) ? 'overhead' : `${compass(n.aim.bearing)} · ${height(n.aim.elevation, true)}`;
  const pass: WidgetProps = { kind: 'pass', title: 'Next at home', line: n.name, time: about, where: w, short: cap(tight), route: n.route ?? '', asOf: `As of ${hhmm(t)}`, inline: `Home · Est. ${time} · ${short(n.aim)}`, rect: `Home · ${time} · ${short(n.aim)}`, url };
  // Read after midnight it still names the right day.
  const over = later > t && later < n.aim.at ? [{ at: later, props: { ...pass, time: far ? `Around ${hhmm(n.aim.at)}` : hhmm(n.aim.at), inline: `Home · Est. ${hhmm(n.aim.at)} · ${short(n.aim)}`, rect: `Home · ${hhmm(n.aim.at)} · ${short(n.aim)}`, asOf: `As of ${clock(t, later)}` } }] : [];
  const end = Math.max(n.endAt, n.aim.at + 1000);
  return [{ at: t, props: pass }, ...over, { at: n.aim.at, props: words('Check the sky', `Last estimate ${hhmm(n.aim.at)}`, url) }, ...last(end)];
}

const next = (p: { hex: string; name: string; callsign: string | null } & Parameters<typeof cities>[0], aim: Aim, bestAt: number, endAt: number): NextPass =>
  ({ hex: p.hex, name: p.name, callsign: p.callsign, startAt: aim.at, bestAt, endAt, aim, route: cities(p) });
// The next one to come into view: from the live sky at home, or from what the server says about it.
export const nextOf = (passes: Plane[], now: number): NextPass | null => {
  const p = passes.filter((x) => !x.turning && !x.inView && x.lostAt == null && x.opening && x.opening.at > now).sort((a, b) => a.opening!.at - b.opening!.at)[0];
  return p ? next(p, p.opening!, p.opening!.at, p.closesAt ?? p.opening!.at + 120000) : null;
};
export function nextFrom(answer: any): NextPass | null {
  const now = answer.now, ok = (r: any) => typeof r?.hex === 'string' && typeof r.name === 'string' && !r.turning && r.window?.start > 0 && [r.window.start, r.window.best, r.window.end, r.window.startBearing, r.window.startElevation].every(Number.isFinite);
  const r = answer.passes.filter(ok).sort((a: any, b: any) => a.window.start - b.window.start)[0], at = (s: number) => now + s * 1000;
  return r ? next({ ...r, callsign: r.callsign ?? null }, { at: at(r.window.start), bearing: r.window.startBearing, elevation: r.window.startElevation }, at(r.window.best), at(r.window.end)) : null;
}
// Worth writing again: anything but how old it is.
export const sameNext = (a: Snapshot, b: Snapshot) => a.state === b.state && a.next?.hex === b.next?.hex && a.next?.callsign === b.next?.callsign
  && (!a.next || !b.next || (hhmm(a.next.aim.at) === hhmm(b.next.aim.at) && sector(a.next.aim.bearing) === sector(b.next.aim.bearing) && height(a.next.aim.elevation, true) === height(b.next.aim.elevation, true)));
