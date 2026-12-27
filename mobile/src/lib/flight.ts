import { typeNames } from '@core/names.js';
import { height } from '@core/words.js';
import type { Feed, Plane } from '../passes/cue';
import { FEED_GONE_MS, FEED_LATE_MS } from '../passes/cue';
import { bearingWords } from '../passes/status';
import { end, hhmm, inDoubt, overhead } from '../passes/words';
import type { LogState } from './logbook';
import { dayName } from './sessions';

// What Flight data says about one flight, section by section. The screen only lays it out.

// How old its numbers are. Anything but 'live' stands still and carries the time it was true.
export type Fresh = { state: 'live' | 'old' | 'lost' | 'offline'; word: string };
export function freshOf(p: Plane, feed: Feed, now: number): Fresh {
  const at = hhmm(p.fixAt), age = now - p.fixAt;
  if (feed.state === 'offline') return { state: 'offline', word: `Offline · ${at}` };
  if (p.lostAt == null && (feed.state === 'live' || (feed.state === 'starting' && age <= FEED_LATE_MS))) return { state: 'live', word: 'Live' };
  return p.lostAt != null && age >= FEED_GONE_MS ? { state: 'lost', word: `Lost track · ${at}` } : { state: 'old', word: `As of ${at}` };
}

export type From = 'home' | 'here' | 'picked';
export type SkyView = { label: string; title: string; from: string; bearing: string | null; angle: string; km: string; ray: boolean; said: string };
// sure: the hills are known and so is where you stand. steady: no ray from a place you have left.
export function skyOf(p: Plane, fresh: Fresh, { from, sure, steady = true }: { from: From; sure: boolean; steady?: boolean }): SkyView {
  const w = p.now, up = Math.round(w.elevation) + 0, deg = Math.round(w.bearing) % 360, over = overhead(w), low = w.elevation < 0, km = (w.dist / 1000).toFixed(1);
  const why = low ? 'Below the horizon' : p.hidden === 'hill' ? 'Behind the hills' : p.hidden === 'blocked' ? 'Blocked from home' : null;
  const side = bearingWords(w.bearing), title = over ? why ?? 'Almost overhead' : `${side} · ${why ? why[0].toLowerCase() + why.slice(1) : String(height(w.elevation, true)).replace(/^(low|high)$/, '$1 in the sky')}`;
  const place = { home: 'home', here: 'where you stand', picked: 'the picked point' }[from];
  return {
    label: sure ? 'In your sky' : 'Estimated position', title, km, angle: `${up}°`.replace('-', '−'), ray: !low && steady,
    from: { home: 'Home', here: 'Here', picked: 'Picked point' }[from], bearing: over ? null : `${deg}° bearing`,
    said: [`${fresh.word.replace(' · ', ', ')}.`, sure ? null : 'Estimated position.', `From ${place},`, over ? 'almost overhead,' : `${side.toLowerCase()}, ${deg} degrees,`,
      why ? `${why.toLowerCase()},` : null, up < 0 ? `${-up} degrees down,` : `${up} degrees up,`, `${km} kilometres away.`].filter(Boolean).join(' '),
  };
}

export type Reading = { label: string; value: string | null; unit?: string; arrow?: 'up' | 'down'; said: string };
export function readingsOf(p: Plane): Reading[] {
  const feet = /^([\d,.-]+) (ft(?: GPS)?)$/.exec(p.level), climb = Math.round(Math.abs(p.vs) / 100) * 100, n = climb.toLocaleString('en'), way = p.vs > 0 ? 'Climbing' : 'Descending';
  const level: Reading = !p.level ? { label: 'Altitude', value: null, said: '' } : { label: 'Altitude', value: feet ? feet[1] : p.level, unit: feet?.[2], said: feet ? `${feet[1]} feet${feet[2] === 'ft' ? '' : ' by GPS'}` : p.level.replace(/^FL/, 'flight level ') };
  return [
    level,
    p.gs == null ? { label: 'Speed', value: null, said: '' } : { label: 'Speed', value: `${Math.round(p.gs)}`, unit: 'kt', said: `${Math.round(p.gs)} knots` },
    !p.vsKnown ? { label: 'Vertical speed', value: null, said: '' } : !climb ? { label: 'Vertical speed', value: 'Level', said: 'level' } : { label: way, value: n, unit: 'ft/min', arrow: p.vs > 0 ? 'up' as const : 'down' as const, said: `${n} feet per minute` },
  ].map((r) => ({ ...r, said: `${r.label}, ${r.said || 'unavailable'}` }));
}

type End = { code: string; city: string | null };
export type RouteView = { title: string; tag?: 'plain' | 'doubt'; line?: string; why?: string; ends?: [End, End]; progress?: number };
export function routeOf(p: Plane, live: boolean): RouteView {
  if (p.routeStatus === 'pending' && live) return { title: 'Looking up the route…' };
  if (p.routeStatus === 'pending' || p.routeStatus === 'error') return { title: 'Route unavailable' };
  const a = end(p.originCity, p.origin), b = end(p.destinationCity, p.destination);
  if (!a && !b) return { title: 'Route unknown', line: p.callsign ? 'No route listed for this callsign.' : undefined };
  if (!a || !b) return { title: 'Reported route', tag: 'plain', line: a ? `From ${p.originCity ?? p.origin}` : `To ${p.destinationCity ?? p.destination}` };
  if (inDoubt(p)) {
    const why = p.fit === 'climbing' ? `Climbing, so it may not be heading to ${p.destinationCity ?? p.destination}.` : p.fit === 'away' ? 'Flying away from the reported destination.' : 'The position doesn’t fit this route.';
    return { title: 'Route uncertain', tag: 'doubt', line: `${a} to ${b}`, why };
  }
  const side = (code: string | null, city: string | null): End => ({ code: code ?? city!, city: code ? city : null });
  return { title: 'Reported route', tag: 'plain', ends: [side(p.origin, p.originCity), side(p.destination, p.destinationCity)], progress: live && p.fit === 'ok' && p.progress != null ? p.progress : undefined };
}

// Only what the title does not say already.
export function aircraftOf(p: Plane): { registration: string | null; line: string | null } {
  const type = typeNames(p.type as any, p.aircraft as any) as { short: string; full: string } | null, has = (whole: string, part: string) => whole.toLowerCase().includes(part.toLowerCase());
  const full = type && !has(p.name, type.short) ? type.full : null, maker = p.manufacturer?.trim(), airline = p.airline?.trim();
  const rest = [p.name, full ?? ''].join(' ');
  return {
    registration: p.registration && p.registration !== p.name ? p.registration : null,
    line: [full, maker && !has(rest, maker.split(/\s+/)[0]) ? maker : null, airline && !has(p.name, airline) ? airline : null].filter(Boolean).join(' · ') || null,
  };
}

export type Visits = { count: number; last: number | null } | 'failed' | null; // null: not answered yet
export function historyOf(p: Plane, { now, book, visits }: { now: number; book: LogState; visits: Visits }): { sighting: string; visits: string } {
  const last = book.log.filter((e) => e.hex === p.hex).reduce((m, e) => Math.max(m, e.at), 0), gone = 'History unavailable', wait = 'Checking history…';
  const day = (t: number) => { const d = dayName(t, now); return /^(Today|Yesterday)$/.test(d) ? d.toLowerCase() : d; };
  return {
    sighting: last ? `${dayName(last, now)} at ${hhmm(last)}` : book.loaded ? 'No earlier sightings' : book.failed ? gone : wait,
    visits: visits === 'failed' ? gone : !visits ? wait : !visits.count ? 'None yet' : `${visits.count} ${visits.count === 1 ? 'visit' : 'visits'}${visits.last ? ` · Last ${day(visits.last)}` : ''}`,
  };
}
export const callsignOf = (p: Plane) => (p.callsign && p.callsign !== p.name && p.callsign !== p.registration ? p.callsign : null);
