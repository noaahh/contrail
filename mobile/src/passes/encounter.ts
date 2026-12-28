import { compatibleFlight, ENCOUNTER_MS } from '@core/sightings.js';

// One aircraft on one flight over home. A transponder's hex alone will not do: the same aircraft
// comes back an hour later as another flight, and nothing opened for the first may lead to the second.
export type Encounter = { id: string; hex: string; callsign: string | null; at: number; seen: number };
type Seen = { hex: string; callsign: string | null };

const LOOSE_MS = 10 * 60000; // without both callsigns to compare, only this close in time is the same flight
const parse = (id: string) => {
  const m = /^([0-9a-f~]{1,10})\.([A-Z0-9]*)\.([0-9a-z]+)$/i.exec(id);
  return m && { hex: m[1].toLowerCase(), callsign: m[2] || null, at: parseInt(m[3], 36) };
};

export function createEncounters() {
  const current = new Map<string, Encounter>();
  const over = new Set<string>(); // ids replaced by a later flight of the same aircraft
  return {
    // The encounter this aircraft is on at `now`, kept while its flight and the hour allow.
    observe({ hex, callsign }: Seen, now: number): Encounter {
      const had = current.get(hex);
      if (had && now - had.seen < ENCOUNTER_MS && compatibleFlight(had, { hex, callsign })) {
        had.seen = now;
        had.callsign ??= callsign;
        return had;
      }
      if (had) over.add(had.id);
      const e = { id: `${hex}.${callsign?.replace(/[^A-Z0-9]/gi, '') ?? ''}.${Math.round(now).toString(36)}`, hex, callsign, at: now, seen: now };
      current.set(hex, e);
      return e;
    },
    // What an id from a link or an earlier launch stands for now. null: that pass is over.
    resolve(id: string): Encounter | null {
      const want = parse(id), e = want && current.get(want.hex);
      if (!want || !e || over.has(id)) return null;
      if (e.id === id) return e;
      const apart = Math.abs(e.seen - want.at);
      if (want.callsign && e.callsign) return want.callsign === e.callsign.replace(/[^A-Z0-9]/gi, '') && apart < ENCOUNTER_MS ? e : null;
      return apart < LOOSE_MS ? e : null;
    },
  };
}
export type Encounters = ReturnType<typeof createEncounters>;
