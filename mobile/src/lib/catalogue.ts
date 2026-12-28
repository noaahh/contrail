import { familyName, familyOf, isRareFamily, missing as notYet } from '@core/collection.js';
import { airlineName, typeNames } from '@core/names.js';
import type { Sighting } from './logbook';

// The logbook by what is in it: types, airlines and airports, each with all its sightings added up,
// and the types that pass over home and are not in it yet.
export type Kind = 'type' | 'airline' | 'airport';
export type Pick = { kind: Kind; key: string };
export type Entry = Pick & {
  name: string; over: string | null; // over: the maker of a type, the city of an airport
  n: number; planes: number;         // sightings, and different aircraft in them
  first: number; last: number;
  among: string[];                   // variants of a type, or the types an airline or airport was seen with; the most frequent first
  rare: boolean;
};
export type Missing = { key: string; name: string; over: string | null; note: string };
type Catalogue = { types: Entry[]; airlines: Entry[]; airports: Entry[]; missing: Missing[] };
type Names = { short: string; full: string; family: string };
const names = (type?: string | null, model?: string | null) => typeNames(type as any, model as any) as Names | null;

const TWO = /^(McDonnell Douglas|De Havilland|ATR|Lockheed Martin|Airbus Helicopters|Textron Aviation)\s+/i;
// "Airbus A320 family" -> Airbus, A320 family. A name of one word is both.
export function split(full: string): { over: string | null; name: string } {
  const maker = TWO.exec(full)?.[1] ?? /^(\S+)\s/.exec(full)?.[1], rest = maker ? full.slice(maker.length).trim() : '';
  return maker && rest ? { over: maker, name: rest[0].toUpperCase() + rest.slice(1) } : { over: null, name: full };
}
const ranked = (all: (string | null | undefined)[]) => { const n = new Map<string, number>(); for (const x of all) if (x) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([x]) => x); };

const airlineOf = (e: Sighting): string | null => airlineName(e.callsign as any, e.airline as any);
const airportsOf = (e: Sighting): string[] => [...new Set([e.origin, e.destination].filter(Boolean) as string[])];
export const keysOf = (e: Sighting): Record<Kind, string[]> => ({ type: [familyOf(e.type, e.aircraft)].filter(Boolean) as string[], airline: [airlineOf(e)].filter(Boolean) as string[], airport: airportsOf(e) });
const cityOf = (e: Sighting, code: string) => (e.origin === code ? e.originCity : e.destinationCity);
export const fullName = (e: { over: string | null; name: string }) => [e.over, e.name].filter(Boolean).join(' ');

export function catalogue(log: Sighting[], stats: any, now: number): Catalogue {
  const by: Record<Kind, Map<string, Sighting[]>> = { type: new Map(), airline: new Map(), airport: new Map() };
  for (const e of log) for (const [kind, keys] of Object.entries(keysOf(e)) as [Kind, string[]][]) for (const k of keys) by[kind].set(k, [...(by[kind].get(k) ?? []), e]);
  const list = (kind: Kind): Entry[] => [...by[kind]].map(([key, all]) => {
    const short = (e: Sighting) => names(e.type, e.aircraft)?.short, at = all.map((e) => e.at);
    const called = kind === 'type' ? split(familyName(key, all.map((e) => ({ type: e.type, model: e.aircraft })))) : { name: key, over: kind === 'airport' ? all.map((e) => cityOf(e, key)).find(Boolean) ?? null : null };
    return { kind, key, ...called, n: all.length, planes: new Set(all.map((e) => e.hex)).size, first: Math.min(...at), last: Math.max(...at), among: ranked(all.map(short)).filter((x) => x !== called.name && x !== fullName(called)), rare: kind === 'type' && isRareFamily(key, stats) };
  }).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

  const missing = notYet(stats, by.type, now, 12).map((m) => ({ key: m.family, ...split(m.name), note: `Passes ${m.often}` }));
  return { types: list('type'), airlines: list('airline'), airports: list('airport'), missing };
}
export const entryOf = (c: Catalogue, p: Pick | null): Entry | null => (p ? { type: c.types, airline: c.airlines, airport: c.airports }[p.kind].find((e) => e.key === p.key) ?? null : null);
