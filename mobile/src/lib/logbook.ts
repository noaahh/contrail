import { createLogbook as createBook, validSighting, validStoredOp } from '@core/sightings.js';

import type { SeenPlace } from './place';

// The logbook on this phone: core/sightings.js backed by SQLite (src/lib/storage.ts), one
// instance per server so marks never go to another.
export type Sighting = {
  id: string; hex: string; at: number; callsign: string | null; registration: string | null; type: string | null; aircraft: string | null;
  airline: string | null; origin: string | null; destination: string | null; originCity: string | null; destinationCity: string | null; leg: string | null;
  place?: SeenPlace;      // where you stood; without it nobody knows
  placePending?: boolean; // taken off here, the server does not know yet
};
export type LogState = {
  log: Sighting[];
  waiting: Set<string>; // ids the server has not confirmed
  pending: number;      // changes still to send, removals too
  loaded: boolean;      // the server's list has been read at least once
  loading: boolean; failed: boolean;
};
type Flight = { hex: string; callsign: string | null } & Record<string, any>;

export function createLogbook({ api, store, newId, now }: {
  api: { list(): Promise<Sighting[]>; put(e: Sighting): Promise<Sighting>; remove(id: string): Promise<unknown>; removePlace(id: string): Promise<unknown> };
  store: { load(): string | null; save(text: string): void }; // save throws when it could not
  newId: () => string; now: () => number;
}) {
  const book = createBook({
    api, now, makeId: newId,
    cache: { load: () => read(store.load()), save: (next: unknown) => store.save(JSON.stringify(next)) },
  }) as any;
  return {
    get: book.get as () => LogState,
    subscribe: book.subscribe as (fn: () => void) => () => void,
    mark: book.mark as (f: Flight, place?: SeenPlace | null, at?: number) => string | null,
    remove: book.remove as (id: string) => boolean,
    removePlace: book.removePlace as (id: string) => boolean,
    load: book.load as () => Promise<void>,
    send: book.send as () => Promise<void>,
    spotted: book.spotted as (f: Flight, at?: number) => Sighting | null,
    close: book.close as () => void,
  };
}

function read(text: string | null) {
  try {
    const v = JSON.parse(text ?? 'null');
    if (v && Array.isArray(v.server) && Array.isArray(v.outbox)) {
      return { server: v.server.filter(validSighting), outbox: v.outbox.filter(validStoredOp), loaded: v.loaded === true };
    }
  } catch { /* unreadable: start from the server's list */ }
  return { server: [], outbox: [] };
}
