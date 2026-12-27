import { sightingOf, spottedIn, validSighting, validStoredOp, withOutbox } from '@core/sightings.js';

import type { SeenPlace } from './place';

// The logbook on this phone: the server's list as last seen, and what the server does not know yet.
// Every change is written down before anyone is told it worked, and sent when there is a connection.
// One instance per server; its marks never go to another (src/lib/storage.ts keeps them apart).
export type Sighting = {
  id: string; hex: string; at: number; callsign: string | null; registration: string | null; type: string | null; aircraft: string | null;
  airline: string | null; origin: string | null; destination: string | null; originCity: string | null; destinationCity: string | null; leg: string | null;
  place?: SeenPlace;      // where you stood; without it nobody knows
  placePending?: boolean; // taken off here, the server does not know yet
};
// tried: it may have reached the server, even if no answer came back.
type Op = { op: 'mark'; entry: Sighting; tried?: boolean } | { op: 'unmark' | 'unplace'; id: string };
type Saved = { server: Sighting[]; outbox: Op[]; loaded?: boolean };
export type LogState = {
  log: Sighting[];
  waiting: Set<string>; // ids the server has not confirmed
  pending: number;      // changes still to send, removals too
  loaded: boolean;      // the server's list has been read at least once
  loading: boolean; failed: boolean;
};
type Flight = { hex: string; callsign: string | null } & Record<string, any>;

const RETRY_MS = 30000;

export function createLogbook({ api, store, newId, now }: {
  api: { list(): Promise<Sighting[]>; put(e: Sighting): Promise<Sighting>; remove(id: string): Promise<unknown>; removePlace(id: string): Promise<unknown> };
  store: { load(): string | null; save(text: string): void }; // save throws when it could not
  newId: () => string; now: () => number;
}) {
  let s = read(store.load()), loading = false, failed = false, writes = 0;
  let sending: Promise<void> | null = null, timer: ReturnType<typeof setTimeout> | undefined, open = true;
  const subs = new Set<() => void>();
  let state = view();

  function view(): LogState {
    const waiting = new Set(s.outbox.flatMap((o) => (o.op === 'mark' ? [o.entry.id] : o.op === 'unplace' ? [o.id] : [])));
    return { log: withOutbox(s.server, s.outbox) as Sighting[], waiting, pending: s.outbox.length, loaded: !!s.loaded, loading, failed };
  }
  const publish = () => { state = view(); subs.forEach((fn) => fn()); };
  // Stored first, then true: if storage fails nothing has changed.
  function commit(next: Saved) {
    try { store.save(JSON.stringify(next)); } catch (e) { console.warn('logbook not saved', e); return false; }
    s = next;
    publish();
    return true;
  }
  // After the server answered, what it said holds even if it cannot be stored.
  const settle = (next: Saved) => { if (!commit(next)) { s = next; publish(); } };

  // place: where you stand right now, or null when that is not sure (src/lib/place.ts seenPlace).
  // at: when it passed, for one marked later from the history.
  function mark(f: Flight, place: SeenPlace | null = null, at = now()): string | null {
    const entry = sightingOf({ ...f, place }, at, newId()) as Sighting;
    if (!commit({ ...s, outbox: [...s.outbox, { op: 'mark', entry }] })) return null;
    void send();
    return entry.id;
  }

  // Takes back this one mark. Unsent it just goes; if it may have arrived, a removal follows it.
  function remove(id: string): boolean {
    const i = s.outbox.findIndex((o) => o.op === 'mark' && o.entry.id === id), op = s.outbox[i];
    const outbox = op?.op === 'mark' && !op.tried ? s.outbox.filter((o) => o !== op) : [...s.outbox, { op: 'unmark' as const, id }];
    if (!commit({ ...s, outbox })) return false;
    void send();
    return true;
  }

  // Takes the place off for good. A mark still waiting here loses it too, so no retry can bring it back.
  function removePlace(id: string): boolean {
    const outbox = s.outbox.map((o): Op => (o.op === 'mark' && o.entry.id === id ? { ...o, entry: bare(o.entry) } : o));
    if (!commit({ ...s, outbox: [...outbox, { op: 'unplace', id }] })) return false;
    void send();
    return true;
  }

  async function run() {
    clearTimeout(timer);
    while (open && s.outbox.length) {
      let op = s.outbox[0];
      if (op.op === 'mark' && !op.tried) {
        const tried: Op = { ...op, tried: true };
        settle({ ...s, outbox: s.outbox.map((o) => (o === op ? tried : o)) });
        op = tried;
      }
      let server = s.server, kept: Sighting | null = null;
      try {
        if (op.op === 'mark') {
          const { entry } = op;
          kept = await api.put(entry);
          // The server answers with an earlier mark of the same encounter when there is one.
          if (!validSighting(kept)) kept = null;
          server = kept ? [kept, ...s.server.filter((e) => e.id !== kept!.id && e.id !== entry.id)] : s.server;
        } else if (op.op === 'unplace') {
          const { id } = op;
          await api.removePlace(id);
          server = s.server.map((e) => (e.id === id ? bare(e) : e));
        } else {
          const { id } = op;
          await api.remove(id);
          server = s.server.filter((e) => e.id !== id);
        }
      } catch (e: any) {
        const gone = op.op === 'unplace' && e?.status === 404; // the sighting itself was taken back
        if (e?.status !== 400 && !gone) { // offline or in trouble: keep it. Refused: it never will be taken.
          if (open) timer = setTimeout(() => void send(), RETRY_MS);
          return;
        }
        console.warn('sighting refused');
      }
      writes++;
      // The server kept an earlier mark of the same encounter: what was queued since is for that one.
      const from = op.op === 'mark' ? op.entry.id : '', to = kept?.id;
      // By its position: removePlace may have replaced it in the list meanwhile.
      settle({ ...s, server, outbox: s.outbox.slice(1).map((o) => (to && o.op !== 'mark' && o.id === from ? { ...o, id: to } : o)) });
    }
  }
  const send = () => (sending ??= run().finally(() => { sending = null; }));

  async function load(): Promise<void> {
    loading = true; failed = false; publish();
    try {
      for (;;) {
        const w = writes, list = await api.list();
        if (w !== writes) continue; // a write landed meanwhile: that list may be from before it
        settle({ ...s, server: list.filter(validSighting), loaded: true });
        break;
      }
    } catch { failed = true; }
    loading = false; publish();
    return send();
  }

  return {
    get: () => state,
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
    mark, remove, removePlace, load, send,
    spotted: (f: Flight): Sighting | null => spottedIn(state.log, f, now()) as Sighting | null,
    close() { open = false; clearTimeout(timer); },
  };
}
const bare = ({ place, ...e }: Sighting): Sighting => e;
export type Logbook = ReturnType<typeof createLogbook>;

function read(text: string | null): Saved {
  try {
    const v = JSON.parse(text ?? 'null');
    if (v && Array.isArray(v.server) && Array.isArray(v.outbox)) {
      return { server: v.server.filter(validSighting), outbox: v.outbox.filter(validStoredOp), loaded: v.loaded === true };
    }
  } catch { /* unreadable: start from the server's list */ }
  return { server: [], outbox: [] };
}
