// Sightings: each time you looked up and marked a plane as spotted. One aircraft (its transponder
// hex) can have many. Shared by the server (server/store.js), which keeps them, and the browser
// (ui/hooks.js useLog), which shows them at once and sends them when it can.
import { cleanPlace } from './seen-place.js';

// Two marks of one plane this close together, on the same flight, are one encounter.
// ponytail: fixed window from the mark, not from when the plane leaves. A plane circling for
// longer than this can be marked twice. Tie it to the pass recorder if that ever matters.
export const ENCOUNTER_MS = 3600000;

// Older cards used a registration or hex as the callsign while waiting for the feed.
function callsignOf(x) {
  const name = (x.callsign ?? x.flight)?.trim().toUpperCase();
  return !name || name === x.registration?.toUpperCase() || name === x.hex?.toUpperCase() ? null : name;
}
export function compatibleFlight(a, b) {
  const ca = callsignOf(a), cb = callsignOf(b);
  return a.hex.toLowerCase() === b.hex.toLowerCase() && (!ca || !cb || ca === cb);
}
export function sameEncounter(a, b) {
  return Math.abs(a.at - b.at) < ENCOUNTER_MS && compatibleFlight(a, b);
}

// Random, so a mark sent twice (a retry after a lost reply) is still one sighting.
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

// A sighting of f: the selected snapshot ({ route: { origin, destination } }), a pass row
// ({ origin, destination, originCity, destinationCity }) or an older entry ({ leg }). f.place: where
// you stood (seen-place.js); the sighting has no `place` when that is not known.
export function sightingOf(f, at = Date.now(), id = newId()) {
  const r = f.route && typeof f.route === 'object' ? f.route : null;
  const place = cleanPlace(f.place);
  const origin = r?.origin?.code ?? f.origin ?? null, destination = r?.destination?.code ?? f.destination ?? null;
  return {
    id, hex: f.hex.toLowerCase(), at, callsign: callsignOf(f), registration: f.registration ?? null, type: f.type ?? null,
    aircraft: f.aircraft ?? f.model ?? null, airline: f.airline ?? r?.airline ?? null,
    origin, destination, originCity: r?.origin?.city ?? f.originCity ?? null, destinationCity: r?.destination?.city ?? f.destinationCity ?? null,
    leg: f.leg ?? (origin && destination ? `${origin} → ${destination}` : null),
    ...(place && { place }),
  };
}

// The sighting of f's current encounter in log (newest first), or null.
export const spottedIn = (log, f, now = Date.now()) => log.find((e) => sameEncounter(e, { hex: f.hex, callsign: callsignOf(f), at: now })) ?? null;

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
export const validSighting = (e) => isObj(e) && typeof e.id === 'string' && e.id.length > 0 && typeof e.hex === 'string' && e.hex.length > 0 && typeof e.at === 'number' && Number.isFinite(e.at);
export const validStoredOp = (o) => isObj(o) && (
  ((o.op === 'unmark' || o.op === 'unplace') && typeof o.id === 'string' && o.id.length > 0)
  || (o.op === 'mark' && isObj(o.entry) && typeof o.entry.id === 'string' && o.entry.id.length > 0)
);

const newest = (a, b) => b.at - a.at;
const withoutPlace = ({ place, ...e }) => e;
// The log as it will be once the outbox is sent: marks not yet confirmed shown, unmarks hidden, places
// taken off with `placePending` until the server knows.
export function withOutbox(server, outbox) {
  let list = Array.isArray(server) ? server.filter(validSighting) : [];
  for (const o of Array.isArray(outbox) ? outbox : []) {
    if (!isObj(o)) continue;
    if (o.op === 'unmark' && typeof o.id === 'string') list = list.filter((e) => e.id !== o.id);
    else if (o.op === 'unplace') list = list.map((e) => (e.id === o.id ? { ...withoutPlace(e), placePending: true } : e));
    else if (o.op === 'mark' && validSighting(o.entry) && !list.some((e) => e.id === o.entry.id || sameEncounter(e, o.entry))) list = [o.entry, ...list];
  }
  return [...list].sort(newest);
}

const RETRY_MS = 30000;

// The offline-first logbook, shared by the browser (src/ui/hooks.js) and the phone
// (mobile/src/lib/logbook.ts). Changes are written to cache before anyone is told they worked, and
// sent one at a time in order so quick mark/undo pairs and offline edits reach the server intact.
// api: { list, put(entry), remove(id), removePlace(id), importOld?() }.
// cache: { load() => { server, outbox, loaded? } | null, save({ server, outbox, loaded? }) }.
// where(): the place to keep with a toggle() made now, or null.
export function createLogbook({ api, cache, now = Date.now, makeId = newId, where = () => null }) {
  const saved = cache.load() ?? {};
  let s = { server: saved.server ?? [], outbox: saved.outbox ?? [], loaded: !!saved.loaded };
  let writes = 0, sending = null, timer = null, loading = false, failed = false, open = true;
  const subs = new Set();

  function view() {
    const log = withOutbox(s.server, s.outbox);
    const waiting = new Set(s.outbox.flatMap((o) => (o.op === 'mark' ? [o.entry.id] : o.op === 'unplace' ? [o.id] : [])));
    return {
      log, waiting, pending: s.outbox.length, loaded: s.loaded, loading, failed,
      seen: new Set(log.map((e) => e.hex)),
      spotted: (f, at = now()) => spottedIn(log, f, at),
      toggle, removePlace,
    };
  }
  let state = view();
  const publish = () => { state = view(); subs.forEach((fn) => fn()); };
  // Stored first, then true: if storage fails nothing has changed.
  function commit(next) {
    const payload = next.loaded ? { server: next.server, outbox: next.outbox, loaded: true } : { server: next.server, outbox: next.outbox };
    try { cache.save(payload); } catch (e) { console.warn('logbook not saved', e); return false; }
    s = next;
    publish();
    return true;
  }
  // After the server answered, what it said holds even if it cannot be stored.
  const settle = (next) => { if (!commit(next)) { s = next; publish(); } };

  // place: where you stood right now, or null when unknown. at: when it passed.
  function mark(f, place = null, at = now()) {
    const entry = sightingOf({ ...f, place }, at, makeId());
    if (!commit({ ...s, outbox: [...s.outbox, { op: 'mark', entry }] })) return null;
    send();
    return entry.id;
  }

  // Takes back this one mark. Unsent it just goes; if it may have arrived, a removal follows it.
  function remove(id) {
    const op = s.outbox.find((o) => o.op === 'mark' && o.entry.id === id);
    const outbox = op && !op.tried ? s.outbox.filter((o) => o !== op) : [...s.outbox, { op: 'unmark', id }];
    if (!commit({ ...s, outbox })) return false;
    send();
    return true;
  }

  // at: when it was seen, for a pass already over. Where you were then is not known any more.
  function toggle(f, at = null) {
    const t = at ?? now(), had = spottedIn(state.log, f, t);
    if (!had) { mark(f, at === null ? where() : null, t); return; }
    if (!commit({ ...s, outbox: [...s.outbox, { op: 'unmark', id: had.id }] })) return;
    send();
  }

  // Takes the place off one sighting, for good. Off the mark too if that still waits here, so it
  // is not sent any more; the server is told in any case, a mark may have arrived without us knowing.
  function removePlace(id) {
    const outbox = s.outbox.map((o) => (o.op === 'mark' && o.entry.id === id ? { ...o, entry: withoutPlace(o.entry) } : o));
    if (!commit({ ...s, outbox: [...outbox, { op: 'unplace', id }] })) return false;
    send();
    return true;
  }

  function send() {
    sending ??= (async () => {
      clearTimeout(timer);
      while (open && s.outbox.length) {
        let op = s.outbox[0];
        if (op.op === 'mark' && !op.tried) {
          const tried = { ...op, tried: true };
          settle({ ...s, outbox: s.outbox.map((o) => (o === op ? tried : o)) });
          op = tried;
        }
        let server = s.server, kept = null;
        try {
          if (op.op === 'mark') {
            kept = await api.put(op.entry);
            if (!validSighting(kept)) kept = null;
            server = kept ? [kept, ...s.server.filter((x) => x.id !== kept.id && x.id !== op.entry.id)] : s.server;
          } else if (op.op === 'unplace') {
            await api.removePlace(op.id);
            server = s.server.map((x) => (x.id === op.id ? withoutPlace(x) : x));
          } else {
            await api.remove(op.id);
            server = s.server.filter((x) => x.id !== op.id);
          }
          writes++;
        } catch (e) {
          // Offline or the server in trouble: keep it and try again. Refused: it never will be.
          const gone = op.op === 'unplace' && e?.status === 404; // the sighting itself was taken back
          if (e?.status !== 400 && !gone) {
            if (open) { clearTimeout(timer); timer = setTimeout(send, RETRY_MS); }
            break;
          }
          if (!gone) console.warn('logbook entry refused', e);
        }
        // The server kept an earlier mark of the same encounter: what is queued since is for that one.
        const from = op.op === 'mark' ? op.entry.id : '', to = kept?.id;
        // By its position: removePlace may have replaced it meanwhile.
        settle({ ...s, server, outbox: s.outbox.slice(1).map((o) => (to && o.op !== 'mark' && o.id === from ? { ...o, id: to } : o)) });
      }
    })().finally(() => { sending = null; });
    return sending;
  }

  async function load() {
    loading = true; failed = false; publish();
    try {
      await api.importOld?.();
      for (;;) {
        const w = writes, list = await api.list();
        // A write landed while the list was on its way: that list may predate it.
        if (w !== writes) continue;
        settle({ ...s, server: list.filter(validSighting), loaded: true });
        break;
      }
    } catch (e) {
      console.warn('logbook unavailable, showing the last copy', e);
      failed = true;
    }
    loading = false; publish();
    return send();
  }

  return {
    get: () => state,
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
    mark, remove, toggle, removePlace, load, send,
    spotted: (f, at = now()) => spottedIn(state.log, f, at),
    close() { open = false; clearTimeout(timer); },
  };
}
