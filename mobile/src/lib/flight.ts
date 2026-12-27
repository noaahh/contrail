import { typeNames } from '@core/names.js';
import { height } from '@core/words.js';
import { hhmm, type Where } from '../passes/words';
import type { Feed, Plane } from '../passes/cue';
import { bearingWords } from '../passes/status';
import type { LogState } from './logbook';
import { dayName } from './sessions';

// Everything on file about one flight, in groups: the flight, where it is from where you stand, and
// what there is about it from before. Distances here and visits over home never share a group.
export type Visits = { count: number; last: number | null } | 'failed' | null; // null: not answered yet
export type Fact = [name: string, value: string];
export function factsOf(p: Plane, { feed, now, book, visits, home }: { feed: Feed; now: number; book: LogState; visits: Visits; home: boolean }): { title: string; note?: string; facts: Fact[] }[] {
  const end = (city: string | null, code: string | null) => (city && code ? `${city} (${code})` : city ?? code), when = (t: number) => `${dayName(t, now)}, ${hhmm(t)}`;
  const type = (typeNames(p.type as any, p.aircraft as any) as any)?.full ?? p.aircraft ?? p.type, level = String(p.level), climb = Math.round(Math.abs(p.vs) / 100) * 100;
  const rows = (...r: [string, string | null | undefined | false][]) => r.filter((x): x is Fact => !!x[1]);
  const old = p.lostAt ?? (feed.state === 'live' ? null : p.fixAt), last = book.log.filter((e) => e.hex === p.hex).reduce((m, e) => Math.max(m, e.at), 0);
  return [
    { title: 'Flight', facts: rows(['From', end(p.originCity, p.origin)], ['To', end(p.destinationCity, p.destination)], ['Airline', p.airline], ['Callsign', p.callsign], ['Registration', p.registration], ['Aircraft', type],
      ['Altitude', level], ['Speed', p.gs != null && `${Math.round(p.gs)} kt`], ['Climb', climb ? `${p.vs > 0 ? 'Climbing' : 'Descending'} ${climb.toLocaleString('en')} ft/min` : 'Level']) },
    { title: home ? 'From home' : 'From where you stand', note: old != null ? `As of ${hhmm(old)}` : undefined, facts: [
      ['Distance', `${(p.now.dist / 1000).toFixed(1)} km`], ['Direction', `${bearingWords(p.now.bearing)} · ${Math.round(p.now.bearing) % 360}°`], ['Height in the sky', p.now.elevation < 0 ? 'Below the horizon' : tall(p.now)]] },
    { title: 'Before', facts: rows(['Your last sighting', last ? when(last) : book.loaded ? 'No earlier sightings' : 'History unavailable'],
      ['Recorded visits over home', visits === 'failed' ? 'History unavailable' : visits && (visits.count ? `${visits.count}${visits.last ? ` · last ${when(visits.last)}` : ''}` : 'None yet')]) },
  ];
}
const tall = (w: Where) => { const s = String(height(w.elevation, true)); return `${s[0].toUpperCase()}${s.slice(1)} · ${Math.round(w.elevation)}°`; };
