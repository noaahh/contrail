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

// The logbook in the browser. Marks and unmarks go into an outbox, kept in storage, and are sent
// one at a time in order, so a quick mark and undo reach the server as they were made, and
// nothing is lost offline. api: { list, put(entry), remove(id), removePlace(id), importOld() }.
// cache: { load() => { server, outbox } | null, save({ server, outbox }) }.
// where(): the place to keep with a mark made now, or null.
export function createLogbook({ api, cache, now = Date.now, where = () => null }) {
  const saved = cache.load() ?? {};
  let server = saved.server ?? [], outbox = saved.outbox ?? [], writes = 0, sending = null, state = null, timer = null;
  const subs = new Set();

  function changed() {
    cache.save({ server, outbox });
    const log = withOutbox(server, outbox);
    state = {
      log,
      seen: new Set(log.map((e) => e.hex)),
      spotted: (f, at = now()) => spottedIn(log, f, at),
      pending: outbox.length,
      toggle, removePlace,
    };
    subs.forEach((fn) => fn());
  }

  // at: when it was seen, for a pass already over. Where you were then is not known any more.
  function toggle(f, at = null) {
    const had = spottedIn(state.log, f, at ?? now()), place = at === null ? where() : null;
    outbox = [...outbox, had ? { op: 'unmark', id: had.id } : { op: 'mark', entry: sightingOf({ ...f, place }, at ?? now()) }];
    changed();
    send();
  }

  // Takes the place off one sighting, for good. Off the mark too if that still waits here, so it
  // is not sent any more; the server is told in any case, a mark may have arrived without us knowing.
  function removePlace(id) {
    outbox = [...outbox.map((o) => (o.op === 'mark' && o.entry.id === id ? { ...o, entry: withoutPlace(o.entry) } : o)), { op: 'unplace', id }];
    changed();
    send();
  }

  function send() {
    sending ??= (async () => {
      clearTimeout(timer);
      while (outbox.length) {
        const op = outbox[0];
        try {
          if (op.op === 'mark') {
            const e = await api.put(op.entry);
            server = [e, ...server.filter((x) => x.id !== e.id && x.id !== op.entry.id)];
            // The server kept an earlier mark of the same encounter: what is queued since is for that one.
            if (e.id !== op.entry.id) outbox = outbox.map((o) => (o.id === op.entry.id ? { ...o, id: e.id } : o));
          } else if (op.op === 'unplace') {
            await api.removePlace(op.id);
            server = server.map((x) => (x.id === op.id ? withoutPlace(x) : x));
          } else {
            await api.remove(op.id);
            server = server.filter((x) => x.id !== op.id);
          }
          writes++;
        } catch (e) {
          // Offline or the server in trouble: keep it and try again. Refused: it never will be.
          const gone = op.op === 'unplace' && e.status === 404; // the sighting itself was taken back
          if (e.status !== 400 && !gone) { clearTimeout(timer); timer = setTimeout(send, RETRY_MS); break; }
          if (!gone) console.warn('logbook entry refused', e);
        }
        outbox = outbox.slice(1); // by its position: removePlace may have replaced it meanwhile
        changed();
      }
    })().finally(() => { sending = null; });
    return sending;
  }

  async function load() {
    try {
      await api.importOld?.();
      const w = writes, list = await api.list();
      // A write landed while the list was on its way: that list may predate it.
      if (w !== writes) return load();
      server = list;
      changed();
    } catch (e) {
      console.warn('logbook unavailable, showing the last copy', e);
    }
    return send();
  }

  changed();
  return {
    get: () => state,
    subscribe: (fn) => (subs.add(fn), () => subs.delete(fn)),
    toggle, removePlace, load, send,
  };
}
