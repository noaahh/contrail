import { direction, height } from '@core/words.js';
import { strip, verified, type Feed, type Hills, type Plane } from '../passes/cue';
import { cap, hhmm, inTime, moving, overhead, type Where } from '../passes/words';
import { bearingWords } from '../passes/status';
import { roughly, SPAN_MS, type Mark } from './strip';

// Around now: which planes have a time in the next 20 minutes, which are only in the sky, and what
// each one says. The screen lays it out; nothing here knows about it.
export type Timed = { plane: Plane; at: number; live: boolean; rough: boolean; time: string; wait: string | null; said: string };
export type Also = { plane: Plane; line: string };
export type Sky = { passes: Plane[]; others: Plane[]; unclear: Plane[] };

// A time as it is known: "Now", "21:29", or "~8 min" once it is only good to the minute.
export function timeOf(when: number, now: number): Pick<Timed, 'at' | 'rough' | 'time' | 'wait' | 'said'> {
  const r = roughly(when, now);
  return { at: r.at, rough: r.rough, time: r.rough ? `~${r.minutes} min` : hhmm(when), wait: r.rough ? `in about ${r.minutes} min` : inTime(when - now), said: r.rough ? `in about ${r.minutes} minutes` : `at ${hhmm(when)}` };
}
export function around({ passes, others, unclear }: Sky, { now, hills, fast }: { now: number; hills: Hills; fast: boolean }): { timed: Timed[]; also: Also[]; unsure: number } {
  const told = verified(hills) && !fast, good = passes.filter((p) => told && !p.turning && (p.inView || p.opening!.at <= now + SPAN_MS));
  const timed = good.map((plane): Timed => (plane.inView ? { plane, at: now, live: true, rough: false, time: 'Now', wait: null, said: 'now' } : { plane, live: false, ...timeOf(plane.opening!.at, now) }))
    .sort((a, b) => +b.live - +a.live || a.at - b.at || a.plane.id.localeCompare(b.plane.id));
  const rest = [...passes, ...unclear, ...others].filter((p) => !good.includes(p) && (told || p.inView));
  const doubt = (p: Plane) => (fast ? null : p.turning ? 'Turning · timing uncertain' : !p.inView ? 'No clear view predicted.' : null);
  const also = rest.map((plane) => ({ plane, line: doubt(plane) ?? liveLine(plane) }));
  return { timed, also: [...also.filter((a) => doubt(a.plane)), ...also.filter((a) => !doubt(a.plane))], unsure: rest.filter(doubt).length };
}
export const marksOf = (timed: Timed[]): Mark[] => timed.map((t) => ({ id: t.plane.id, at: t.at, live: t.live, rough: t.rough }));

// "South west · halfway up"
const from = (w: Where) => (overhead(w) ? 'Almost straight overhead' : `${cap(direction(w.bearing))} · ${String(height(w.elevation, true)).replace(/^(low|high)$/, '$1 in the sky')}`);
// "North · moving left"; how high it stands when it does not move across.
export const liveLine = (p: Plane) => { const m = moving(p.motion)?.toLowerCase(); return m && !overhead(p.now) ? `${bearingWords(p.now.bearing)} · ${m}` : from(p.now); };
export const lineOf = (t: Timed) => (t.live ? liveLine(t.plane) : from(t.plane.opening!));
// One reason to look, or none: why it is recommended, else how long there is to see it.
export function reasonOf({ plane: p, live }: Timed, now: number): string | null {
  // The reason is about the highest point, the line above it about where the plane comes into sight.
  if (p.reason === 'Almost straight overhead' && !overhead(live ? p.now : p.opening!)) return 'Passes almost straight overhead';
  if (p.reason) return p.reason;
  const from = live ? now : p.opening?.at, min = p.closesAt != null && from != null ? Math.round((p.closesAt - from) / 60000) : 0;
  return min < 1 ? null : `In sight for ${live ? 'another ' : ''}${min} ${min === 1 ? 'minute' : 'minutes'}`;
}
// The one in focus has no time any more. news: whether there still is any of it.
export function goneOf(p: Plane, news: boolean, now: number): { name: string; line: string } {
  if (p.receding || (p.closesAt != null && p.closesAt <= now)) return { name: p.name, line: 'That pass has ended.' };
  if (!news) return { name: `Lost track of ${p.name}`, line: `Last seen at ${hhmm(p.lostAt ?? p.fixAt)}.` };
  return { name: p.name, line: p.turning ? 'Turning · timing uncertain' : 'No clear view predicted.' };
}
// What the card opens on: the pass worth catching, else what is up now, else the next one.
export const firstOf = (timed: Timed[]) => (timed.find((t) => t.plane.reason) ?? timed[0])?.plane.id ?? null;
// Around the one in focus: the others of its circle first, then everyone else in order.
export function rowsFor(timed: Timed[], focus: string | null, circle: string[]): Timed[] {
  const rest = timed.filter((t) => t.plane.id !== focus), near = (t: Timed) => circle.includes(t.plane.id);
  return circle.includes(focus ?? '') ? [...rest.filter(near), ...rest.filter((t) => !near(t))] : rest;
}
// One step for VoiceOver, through every flight of every circle.
export const step = (ids: string[], id: string | null, by: number) => ids[Math.max(0, Math.min(ids.length - 1, (id == null ? -1 : ids.indexOf(id)) + by))] ?? null;

// What keeps the list from being sure, and whether asking again helps.
export type Notice = { title: string; retry?: boolean };
export function noticeOf({ feed, hills, busy, fast }: { feed: Feed; hills: Hills; busy: boolean; fast: boolean }): Notice | null {
  if (busy) return { title: 'Two other places are being watched.', retry: true };
  if (feed.state === 'starting') return { title: 'Checking the sky…', retry: feed.slow };
  if (feed.state === 'offline' || feed.state === 'delayed') { const s = strip(feed, hills)!; return { title: s.title, retry: s.retry }; }
  if (fast) return { title: 'Moving quickly · positions are approximate' };
  return hills === 'loading' ? { title: 'Checking what will clear the hills…' } : hills === 'flat' ? { title: 'Hills unavailable · heights estimated', retry: true } : null;
}

// --- the light ---
export type Light = { sunset: number | null; line: string; rows?: { heightM: number; until: number | null }[] }; // core's eveningLight
const cruise = (l: Light) => l.rows![l.rows!.length - 1];
// The row under the strip. told: the strip has the sunset's time already.
export function sunRow(l: Light, now: number, told: boolean): string {
  if (l.sunset == null) return l.line;
  const top = cruise(l).until, lit = `unlit at 11 km ${top == null ? 'all night' : `until ${hhmm(top)}`}`;
  if (l.sunset > now + SPAN_MS) return `Sunset ${hhmm(l.sunset)} · See tonight’s light`;
  if (top != null && top <= now) return 'Planes are in shadow · Light & sky';
  return l.sunset >= now && !told ? `Sunset ${hhmm(l.sunset)} · s${lit}` : `S${lit}`;
}
export const stillLit = (l: Light, now: number) => l.sunset != null && now >= l.sunset && (cruise(l).until ?? Infinity) > now;
// When it is quiet: how long there is still something to see up there.
export const quietRows = (l: Light, now: number) => (l.rows ?? []).filter((r) => (r.heightM === 5000 || r.heightM === 11000) && (r.until == null || r.until > now))
  .map((r) => `${r.heightM / 1000} km up · sunlit ${r.until == null ? 'all night' : `until ${hhmm(r.until)}`}`);
// Every height's bar on one scale: from the sunset to the last one that ends.
export function bars(l: Light, now: number): { km: string; until: string; part: number; over: boolean }[] {
  if (l.sunset == null) return [];
  const most = Math.max(1, ...l.rows!.map((r) => (r.until ?? 0) - l.sunset!));
  return l.rows!.map((r) => ({ km: `${r.heightM / 1000} km`, until: r.until == null ? 'Sunlit all night' : r.until <= now ? 'Already in shadow' : hhmm(r.until), part: r.until == null ? 1 : Math.max(0, (r.until - l.sunset!) / most), over: r.until != null && r.until <= now }));
}
