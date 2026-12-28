// The logbook's offline copy (core/sightings.js) in this browser's storage.
import { newId, validSighting, validStoredOp } from '../core/sightings.js';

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
