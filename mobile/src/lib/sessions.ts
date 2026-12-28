import { journal } from '@core/collection.js';
import { placeWords } from '@core/seen-place.js';
import { sunPosition } from '@core/sun.js';
import { phaseOf } from '@core/theme.js';
import { dayName, hhmm } from '@core/time.js';
import type { Phase } from '../engine/heavens';
import { cities } from '../passes/words';
import { catalogue, fullName, keysOf, type Kind, type Pick } from './catalogue';
import type { Sighting } from './logbook';
import type { Point } from './place';

// The logbook as it is read: watching sessions, newest first, as core/collection.js divides them.
// from, to: the ends of its route, large: airport codes when both are known. big: what stands there otherwise.
export type Seen = { id: string; at: number; name: string; time: string; from: End; to: End; big: string | null; detail: string; phase: Phase; keys: Record<Kind, string[]>; first: string | null; waiting: boolean };
type End = { code: string; city: string | null } | null;
export type Watch = { key: string; day: string; when: string; data: Seen[] };

const span = (a: number, b: number) => (hhmm(a) === hhmm(b) ? hhmm(a) : `${hhmm(a)} to ${hhmm(b)}`);

export function sessionsOf(log: Sighting[], waiting: Set<string>, home: Point, now: number): Watch[] {
  const byId = new Map(log.map((e) => [e.id, e])), firsts = new Map(catalogue(log, null, now).types.map((t) => [t.key, t]));
  return (journal(log) as any[]).map((s, i, all) => ({
    key: s.key, day: dayName(s.start, now), when: span(s.start, s.end),
    data: [...s.sightings].reverse().map((x: any): Seen => {
      const e = byId.get(x.id)!, keys = keysOf(e), type = firsts.get(keys.type[0]), both = !!e.origin && !!e.destination, big = both ? null : cities(e) ?? e.registration ?? e.callsign;
      return {
        id: e.id, at: e.at, name: x.who, time: hhmm(e.at), keys, waiting: waiting.has(e.id) || !!e.placePending,
        from: both ? { code: e.origin!, city: e.originCity } : null, to: both ? { code: e.destination!, city: e.destinationCity } : null,
        // A private plane's callsign is its registration again.
        big, detail: [e.registration, e.callsign === e.registration?.replace('-', '') ? null : e.callsign, e.place && placeWords(e.place, home)].filter((x) => x && x !== big).join(' · '),
        // The light it flew in. Home is near enough for that, wherever you stood.
        phase: phaseOf(sunPosition(e.at, home.lat, home.lon).altitude) as Phase,
        first: i < all.length - 1 && type?.first === e.at ? fullName(type) : null, // on the first evening everything would be a first
      };
    }),
  }));
}
// Only the planes of one type, airline or airport, and the sessions that had any.
export const only = (all: Watch[], p: Pick | null) => (p ? all.map((w) => ({ ...w, data: w.data.filter((s) => s.keys[p.kind].includes(p.key)) })).filter((w) => w.data.length) : all);
