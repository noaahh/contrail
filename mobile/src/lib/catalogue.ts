import { often } from '@core/collection.js';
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
export type Catalogue = { types: Entry[]; airlines: Entry[]; airports: Entry[]; missing: Missing[] };
type Names = { short: string; full: string; family: string };
const names = (type?: string | null, model?: string | null) => typeNames(type as any, model as any) as Names | null;

// A type core/names.js does not know has only its model's name, which is spelled in many ways: its
// code holds it together.
export const typeKey = (type?: string | null, model?: string | null): string | null => names(type)?.family ?? names(null, model)?.family ?? null;
const TWO = /^(McDonnell Douglas|De Havilland|ATR|Lockheed Martin|Airbus Helicopters|Textron Aviation)\s+/i;
// "Airbus A320 family" -> Airbus, A320 family. A name of one word is both.
export function split(full: string): { over: string | null; name: string } {
  const maker = TWO.exec(full)?.[1] ?? /^(\S+)\s/.exec(full)?.[1], rest = maker ? full.slice(maker.length).trim() : '';
  return maker && rest ? { over: maker, name: rest[0].toUpperCase() + rest.slice(1) } : { over: null, name: full };
}
const shortest = (all: (string | null | undefined)[]) => (all.filter(Boolean) as string[]).sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? null;
const ranked = (all: (string | null | undefined)[]) => { const n = new Map<string, number>(); for (const x of all) if (x) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([x]) => x); };

export const airlineOf = (e: Sighting): string | null => airlineName(e.callsign as any, e.airline as any);
export const airportsOf = (e: Sighting): string[] => [...new Set([e.origin, e.destination].filter(Boolean) as string[])];
export const keysOf = (e: Sighting): Record<Kind, string[]> => ({ type: [typeKey(e.type, e.aircraft)].filter(Boolean) as string[], airline: [airlineOf(e)].filter(Boolean) as string[], airport: airportsOf(e) });
const cityOf = (e: Sighting, code: string) => (e.origin === code ? e.originCity : e.destinationCity);
// The family's name; for a type only known by its model, the shortest way it was spelled.
const typeName = (key: string, seen: { type?: string | null; model?: string | null }[]) => (seen.some((s) => s.type && names(s.type)?.family === key && names(s.type)!.full !== s.type.trim()) ? key : shortest(seen.map((s) => s.model)) ?? key);

// Rare: the history is long enough to tell, and the whole family passed over at most twice.
const MIN_PASSES = 50, RARE = 2;
export const fullName = (e: { over: string | null; name: string }) => [e.over, e.name].filter(Boolean).join(' ');

export function catalogue(log: Sighting[], stats: any, now: number): Catalogue {
  const by: Record<Kind, Map<string, Sighting[]>> = { type: new Map(), airline: new Map(), airport: new Map() };
  for (const e of log) for (const [kind, keys] of Object.entries(keysOf(e)) as [Kind, string[]][]) for (const k of keys) by[kind].set(k, [...(by[kind].get(k) ?? []), e]);
  const passed = new Map<string, number>(), known = (stats?.totals?.passes ?? 0) >= MIN_PASSES && !!stats?.types;
  for (const t of stats?.types ?? []) { const k = typeKey(t.type, t.model); if (k) passed.set(k, (passed.get(k) ?? 0) + t.n); }
  const list = (kind: Kind): Entry[] => [...by[kind]].map(([key, all]) => {
    const short = (e: Sighting) => names(e.type, e.aircraft)?.short, at = all.map((e) => e.at);
    const called = kind === 'type' ? split(typeName(key, all.map((e) => ({ type: e.type, model: e.aircraft })))) : { name: key, over: kind === 'airport' ? all.map((e) => cityOf(e, key)).find(Boolean) ?? null : null };
    return { kind, key, ...called, n: all.length, planes: new Set(all.map((e) => e.hex)).size, first: Math.min(...at), last: Math.max(...at), among: ranked(all.map(short)).filter((x) => x !== called.name && x !== fullName(called)), rare: kind === 'type' && known && (passed.get(key) ?? 0) <= RARE };
  }).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

  const passing = new Map<string, { n: number; seen: { type: string; model: string | null }[] }>(), days = stats?.totals?.since ? (now - stats.totals.since) / 86400000 : 0;
  for (const t of stats?.types ?? []) {
    const key = typeKey(t.type, t.model);
    if (!key || by.type.has(key)) continue;
    const x = passing.get(key) ?? { n: 0, seen: [] };
    x.n += t.n; x.seen.push({ type: t.type, model: t.model ?? null }); passing.set(key, x);
  }
  const missing = [...passing].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, 12).map(([key, x]) => ({ key, ...split(typeName(key, x.seen)), note: `Passes ${often(x.n, days)}` }));
  return { types: list('type'), airlines: list('airline'), airports: list('airport'), missing };
}
export const entryOf = (c: Catalogue, p: Pick | null): Entry | null => (p ? { type: c.types, airline: c.airlines, airport: c.airports }[p.kind].find((e) => e.key === p.key) ?? null : null);
