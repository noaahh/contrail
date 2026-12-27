import { journal } from '@core/collection.js';
import { typeNames } from '@core/names.js';
import { placesWords, placeWords } from '@core/seen-place.js';
import { cities, hhmm } from '../passes/words';
import type { Sighting } from './logbook';
import type { Point } from './place';

// The logbook as it is read: watching sessions, newest first, as core/collection.js divides them.
export type Seen = { id: string; at: number; name: string; time: string; line: string; where: string; detail: string; place: Sighting['place'] | null; waiting: boolean };
export type Watch = { key: string; title: string; where: string; data: Seen[] };

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// "Today", "Yesterday", "Saturday, 20 June", with the year when it is another one. By this phone's days.
export function dayName(ms: number, now: number): string {
  const d = new Date(ms), n = new Date(now), days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${WEEK[d.getDay()]}, ${d.getDate()} ${MONTH[d.getMonth()]}${d.getFullYear() === n.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}
const span = (a: number, b: number) => (hhmm(a) === hhmm(b) ? hhmm(a) : `${hhmm(a)} to ${hhmm(b)}`);

export function sessionsOf(log: Sighting[], waiting: Set<string>, home: Point, now: number): Watch[] {
  const byId = new Map(log.map((e) => [e.id, e]));
  return (journal(log) as any[]).map((s) => ({
    key: s.key, title: `${dayName(s.start, now)} · ${span(s.start, s.end)}`, where: placesWords(s.sightings.map((x: any) => x.place), home),
    data: [...s.sightings].reverse().map((x: any): Seen => {
      const e = byId.get(x.id)!, detail = [e.callsign, (typeNames(e.type as any, e.aircraft as any) as any)?.full].filter(Boolean).join(' · ');
      return {
        id: e.id, at: e.at, name: x.who, time: hhmm(e.at), place: e.place ?? null, where: placeWords(e.place ?? null, home), waiting: waiting.has(e.id) || !!e.placePending,
        line: [cities(e) ?? (e.leg ? e.leg.replace('→', 'to') : null), e.registration].filter(Boolean).join(' · ') || 'Route unknown', detail,
      };
    }),
  }));
}

// "3 sightings · 3 types", and the types seen more than once, the most frequent first.
export function counts(log: Sighting[]): { line: string; most: string | null } {
  const n = new Map<string, number>();
  for (const e of log) { const f = (typeNames(e.type as any, e.aircraft as any) as any)?.family; if (f) n.set(f, (n.get(f) ?? 0) + 1); }
  const many = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`;
  const top = [...n].filter(([, k]) => k > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
  return { line: [many(log.length, 'sighting'), n.size && many(n.size, 'type')].filter(Boolean).join(' · '), most: top.length ? `Most seen: ${top.map(([f, k]) => `${f} × ${k}`).join(' · ')}` : null };
}
