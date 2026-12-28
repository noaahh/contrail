import { timeline } from '@core/tonight.js';
import { DAY_MS, dayName, hhmm, MONTH } from '@core/time.js';
import { cap, direction } from '@core/words.js';
import { cities } from '../passes/words';
import type { Sighting } from './logbook';

// What the server recorded over home, a day of home's own clock at a time, wherever the phone is.
const DAYS = 30;
export const LIMIT = 500; // the most the server sends at once

export type Zone = { hhmm: (ms: number) => string; parts: (ms: number) => number[] }; // y, m, d, h, min, s
// By format() alone: not every JS engine on the phone takes a date apart. An unknown zone is this phone's.
export function zone(name: string | null): Zone {
  const make = (timeZone?: string) => new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let f: Intl.DateTimeFormat;
  try { f = make(name ?? undefined); } catch { f = make(); }
  const parts = (ms: number) => { const [d, m, y, h, min, s] = f.format(ms).match(/\d+/g)!.map(Number); return [y, m, d, h % 24, min, s]; };
  return { parts, hhmm: (ms) => { const p = parts(ms); return `${String(p[3]).padStart(2, '0')}:${String(p[4]).padStart(2, '0')}`; } };
}
// Midnight `back` days ago there.
export function midnight(z: Zone, now: number, back = 0): number {
  const [y, m, d] = z.parts(now), want = Date.UTC(y, m - 1, d - back);
  let t = want;
  for (let i = 0; i < 2; i++) { const p = z.parts(t); t += want - Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5]); }
  return t;
}
export const slice = (z: Zone, now: number, back: number) => ({ since: midnight(z, now, back), until: back ? midnight(z, now, back - 1) : undefined });
export const furthest = (z: Zone, now: number, since: number | null | undefined) => (since ? Math.max(0, Math.min(DAYS, Math.round((midnight(z, now) - midnight(z, since)) / DAY_MS))) : 1);
// Named by home's calendar, at noon so that no clock change moves it.
export const nameOfDay = (z: Zone, now: number, back: number) => { const local = (ms: number) => { const [y, m, d] = z.parts(ms); return new Date(y, m - 1, d, 12).getTime(); }; return dayName(local(midnight(z, now, back) + DAY_MS / 2), local(now)); };

// "Today, 18 June"
export function titleOfDay(z: Zone, now: number, back: number): string {
  const [, m, d] = z.parts(midnight(z, now, back) + DAY_MS / 2), name = nameOfDay(z, now, back);
  return back < 2 ? `${name}, ${d} ${MONTH[m - 1]}` : name;
}
// What was there in one part of the day, in the order it came: newest first.
export const inSpan = (rows: Row[], start: number, end: number) => rows.filter((r) => r.pass.at >= start && r.pass.at <= end);

export type Row = { key: string; name: string; time: string; route: string; angle: string; up: string; detail: string; sighting: string | null; pass: any };
export function rowsOf(passes: any[], log: Sighting[], z: Zone): Row[] {
  return (timeline({ history: passes, log } as any).passed as any[]).map(({ key, who, pass: p, sighting }) => ({
    key, name: who, time: z.hhmm(p.at), sighting: sighting?.id ?? null, pass: p,
    route: cities(p) ?? (p.origin && p.destination ? `${p.origin} to ${p.destination}` : p.callsign?.trim() || 'Route unknown'),
    // The highest it was seen at, or how high it stood when it was closest.
    angle: Number.isFinite(p.maxElev) ? `${Math.round(p.maxElev)}° up at its highest` : `At closest approach · ${Math.round(p.elev)}° up`,
    up: `${Math.round(Number.isFinite(p.maxElev) ? p.maxElev : p.elev)}° up`,
    detail: [p.registration, p.callsign?.trim(), p.model ?? p.type, `${cap(direction(p.bearing))} · ${(p.dist / 1000).toFixed(1)} km at its closest`].filter(Boolean).join(' · '),
  }));
}
// Only said when it matters: home's clock shows another time than this phone.
export const zoneNote = (z: Zone, now: number) => (z.hhmm(now) === hhmm(now) ? null : `home time, ${z.hhmm(now)} there now`);
