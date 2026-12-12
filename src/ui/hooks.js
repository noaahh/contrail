import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { store } from '../store.js';
import { importSeen, markSeen, readSeen, readStats, unmarkSeen } from '../api.js';

// One slice of the store. A component re-renders only when its slice changes; the store keeps
// unchanged parts identical between snapshots (store.js share()).
export const useStore = (select) => useSyncExternalStore(store.subscribe, () => select(store.get()));

const media = (q) => {
  const m = matchMedia(q);
  return () => useSyncExternalStore((fn) => (m.addEventListener('change', fn), () => m.removeEventListener('change', fn)), () => m.matches);
};
export const useWide = media('(min-width: 768px)');
export const touch = matchMedia('(pointer: coarse)').matches;

// Something fetched now and then, shared by every component showing it, fetched only while one is.
function shared(load, everyMs) {
  let value = null, timer = null, users = 0;
  const subs = new Set();
  const refresh = () => load().then((v) => { value = v; subs.forEach((fn) => fn()); }, (e) => console.warn(e.message));
  const subscribe = (fn) => {
    subs.add(fn);
    if (users++ === 0) { refresh(); timer = setInterval(refresh, everyMs); }
    return () => { subs.delete(fn); if (--users === 0) clearInterval(timer); };
  };
  return { use: () => useSyncExternalStore(subscribe, () => value), refresh };
}
export const stats = shared(readStats, 5 * 60000);

// Spotting log: aircraft you marked as spotted, kept by the server (/api/seen). A logbook from
// before, in this browser's localStorage, is sent to the server once and kept there as it was.
const LOG_KEY = 'plane-gazing:seen', IMPORTED_KEY = 'plane-gazing:seen-imported';
const localLog = () => { try { return localStorage.getItem(IMPORTED_KEY) ? [] : JSON.parse(localStorage.getItem(LOG_KEY)) ?? []; } catch { return []; } };
export function useLog() {
  const [log, setLog] = useState(localLog);
  useEffect(() => {
    const old = localLog();
    const load = old.length
      ? importSeen(old).then((r) => { try { localStorage.setItem(IMPORTED_KEY, String(Date.now())); } catch {} return r.seen; })
      : readSeen();
    load.then(setLog, (e) => console.warn('logbook unavailable', e));
  }, []);
  return useMemo(() => ({
    log,
    seen: new Set(log.map((e) => e.hex)),
    // f: the selected snapshot or a pass row: { hex, callsign, registration, type, aircraft, airline, leg | route }
    toggle(f) {
      const had = log.some((e) => e.hex === f.hex);
      const entry = {
        hex: f.hex, callsign: f.callsign, registration: f.registration, type: f.type, aircraft: f.aircraft, airline: f.airline,
        leg: f.leg ?? (f.route?.origin ? `${f.route.origin.code} → ${f.route.destination.code}` : null), at: Date.now(),
      };
      setLog(had ? log.filter((e) => e.hex !== f.hex) : [entry, ...log]);
      (had ? unmarkSeen(f.hex) : markSeen(entry)).then(() => stats.refresh(), (e) => { console.warn('logbook not saved', e); setLog(log); });
    },
  }), [log]);
}

// What the overlay covers on the sky: the rectangles of its cards, pills and buttons, in the store
// as `occupied` so the scene keeps plane labels out from under them. Looked up again when the
// overlay's elements come, go, move or change size: not every frame.
const OCCUPIES = '.glass, .glass-panel, button, [data-occupies]';
export function useOccupied() {
  useEffect(() => {
    const root = document.getElementById('overlay');
    if (!root) return;
    let raf = 0, watched = new Set();
    const sizes = new ResizeObserver(() => schedule());
    sizes.observe(document.body);
    function scan() {
      raf = 0;
      const rects = [], now = new Set();
      for (const el of root.querySelectorAll(OCCUPIES)) {
        if (el.parentElement?.closest(OCCUPIES)) continue; // a button inside a card: the card covers it
        now.add(el);
        if (!watched.has(el)) sizes.observe(el); // reports once when observed: one more scan, then quiet
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        rects.push({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
      }
      for (const el of watched) if (!now.has(el)) sizes.unobserve(el);
      watched = now;
      store.set({ occupied: rects });
    }
    function schedule() { if (!raf) raf = requestAnimationFrame(scan); }
    const changes = new MutationObserver(schedule);
    changes.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    schedule();
    return () => { cancelAnimationFrame(raf); sizes.disconnect(); changes.disconnect(); store.set({ occupied: [] }); };
  }, []);
}
