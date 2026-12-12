// Sightings: each time you looked up and marked a plane as spotted. One aircraft (its transponder
// hex) can have many. Shared by the server (server/store.js), which keeps them, and the browser
// (ui/hooks.js useLog), which shows them at once and sends them when it can.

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
// ({ origin, destination, originCity, destinationCity }) or an older entry ({ leg }).
export function sightingOf(f, at = Date.now(), id = newId()) {
  const r = f.route && typeof f.route === 'object' ? f.route : null;
  const origin = r?.origin?.code ?? f.origin ?? null, destination = r?.destination?.code ?? f.destination ?? null;
  return {
    id, hex: f.hex.toLowerCase(), at, callsign: callsignOf(f), registration: f.registration ?? null, type: f.type ?? null,
    aircraft: f.aircraft ?? f.model ?? null, airline: f.airline ?? r?.airline ?? null,
    origin, destination, originCity: r?.origin?.city ?? f.originCity ?? null, destinationCity: r?.destination?.city ?? f.destinationCity ?? null,
    leg: f.leg ?? (origin && destination ? `${origin} → ${destination}` : null),
  };
}

// The sighting of f's current encounter in log (newest first), or null.
export const spottedIn = (log, f, now = Date.now()) => log.find((e) => sameEncounter(e, { hex: f.hex, callsign: callsignOf(f), at: now })) ?? null;

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const validSighting = (e) => isObj(e) && typeof e.id === 'string' && e.id.length > 0 && typeof e.hex === 'string' && e.hex.length > 0 && typeof e.at === 'number' && Number.isFinite(e.at);
const validStoredOp = (o) => isObj(o) && (
  (o.op === 'unmark' && typeof o.id === 'string' && o.id.length > 0)
  || (o.op === 'mark' && isObj(o.entry) && typeof o.entry.id === 'string' && o.entry.id.length > 0)
);

const newest = (a, b) => b.at - a.at;
// The log as it will be once the outbox is sent: marks not yet confirmed shown, unmarks hidden.
export function withOutbox(server, outbox) {
  let list = Array.isArray(server) ? server.filter(validSighting) : [];
  for (const o of Array.isArray(outbox) ? outbox : []) {
    if (!isObj(o)) continue;
    if (o.op === 'unmark' && typeof o.id === 'string') list = list.filter((e) => e.id !== o.id);
    else if (o.op === 'mark' && validSighting(o.entry) && !list.some((e) => e.id === o.entry.id || sameEncounter(e, o.entry))) list = [o.entry, ...list];
  }
  return [...list].sort(newest);
}

// Each pending operation has its own key. A second tab saving its own queue cannot
// erase an offline mark made in this tab. The last confirmed list is only a cache.
export function logCache(key, storage = () => localStorage) {
  const prefix = key + ':pending:';
  let previous = new Map(), last = 0;
  const items = (ops) => new Map(ops.map((op) => [prefix + op.key, JSON.stringify(op)]));
  return {
    load() {
      let s;
      try { s = storage(); } catch { return null; }
      if (!s) return null;
      const outbox = [], bad = [];
      try {
        for (let i = 0; i < s.length; i++) {
          const k = s.key(i);
          if (!k?.startsWith(prefix)) continue;
          try {
            const op = JSON.parse(s.getItem(k));
            if (validStoredOp(op)) outbox.push(op);
            else bad.push(k);
          } catch { bad.push(k); }
        }
      } catch { return null; }
      for (const k of bad) { try { s.removeItem(k); } catch {} }
      outbox.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      previous = items(outbox);
      last = outbox.at(-1)?.order ?? 0;
      let server = [];
      try {
        const parsed = JSON.parse(s.getItem(key) ?? '[]');
        if (Array.isArray(parsed)) server = parsed.filter(validSighting);
      } catch {}
      return { server, outbox };
    },
    save({ server, outbox }) {
      try {
        const s = storage();
        for (const op of outbox) if (!op.key) {
          op.key = newId();
          op.order = last = Math.max(last + 1, Date.now());
        }
        const current = items(outbox);
        for (const [k, value] of current) if (previous.get(k) !== value) s.setItem(k, value);
        for (const k of previous.keys()) if (!current.has(k)) s.removeItem(k);
        previous = current;
        s.setItem(key, JSON.stringify(server));
      } catch { /* Private browsing and storage limits can leave only the in-memory copy. */ }
    },
  };
}

const RETRY_MS = 30000;

// The logbook in the browser. Marks and unmarks go into an outbox, kept in storage, and are sent
// one at a time in order, so a quick mark and undo reach the server as they were made, and
// nothing is lost offline. api: { list, put(entry), remove(id), importOld() }.
// cache: { load() => { server, outbox } | null, save({ server, outbox }) }.
export function createLogbook({ api, cache, now = Date.now }) {
  const saved = cache.load() ?? {};
  let server = saved.server ?? [], outbox = saved.outbox ?? [], writes = 0, sending = null, state = null, timer = null;
  const subs = new Set();

  function changed() {
    cache.save({ server, outbox });
    const log = withOutbox(server, outbox);
    state = {
      log,
      seen: new Set(log.map((e) => e.hex)),
      spotted: (f) => spottedIn(log, f, now()),
      pending: outbox.length,
      toggle,
    };
    subs.forEach((fn) => fn());
  }

  function toggle(f) {
    const had = spottedIn(state.log, f, now());
    outbox = [...outbox, had ? { op: 'unmark', id: had.id } : { op: 'mark', entry: sightingOf(f, now()) }];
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
            // The server kept an earlier mark of the same encounter: an undo queued since is for that one.
            if (e.id !== op.entry.id) outbox = outbox.map((o) => (o.op === 'unmark' && o.id === op.entry.id ? { ...o, id: e.id } : o));
          } else {
            await api.remove(op.id);
            server = server.filter((x) => x.id !== op.id);
          }
          writes++;
        } catch (e) {
          // Offline or the server in trouble: keep it and try again. Refused: it never will be.
          if (e.status !== 400) { clearTimeout(timer); timer = setTimeout(send, RETRY_MS); break; }
          console.warn('logbook entry refused', e);
        }
        outbox = outbox.filter((o) => o !== op);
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
    toggle, load, send,
  };
}
