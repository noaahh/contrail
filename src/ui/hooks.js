import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { store } from '../store.js';
import { onSkyFirst, skyFirst } from '../sky-first.js';
import { deleteSighting, deleteSightingPlace, importSeen, putSighting, readProfile, readSightings, readStats } from '../api.js';
import { createLogbook } from '../../core/sightings.js';
import { logCache } from '../log-cache.js';
import { placeFrom } from '../../core/seen-place.js';
import { keepLocating, lastFix } from '../place.js';

// One slice of the store. A component re-renders only when its slice changes; the store keeps
// unchanged parts identical between snapshots (store.js share()).
export const useStore = (select) => useSyncExternalStore(store.subscribe, () => select(store.get()));

const media = (q) => {
  const m = matchMedia(q);
  return () => useSyncExternalStore((fn) => (m.addEventListener('change', fn), () => m.removeEventListener('change', fn)), () => m.matches);
};
export const useWide = media('(min-width: 768px)');
// Too low a window for the horizon under the map.
export const useLow = media('(max-height: 599px)');
// The sky or the map first, see sky-first.js.
export const useSkyFirst = () => useSyncExternalStore(onSkyFirst, skyFirst);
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

// The logbook: every sighting, kept by the server (/api/sightings), with a copy and the marks
// not yet sent in localStorage, so it opens and takes marks offline (core/sightings.js).
// A logbook from before sightings, in localStorage, is sent to the server once.
const LOG_KEY = 'plane-gazing:seen', IMPORTED_KEY = 'plane-gazing:seen-imported', BOOK_KEY = 'plane-gazing:logbook';
const logbook = createLogbook({
  api: {
    list: readSightings, put: putSighting, remove: deleteSighting, removePlace: deleteSightingPlace,
    async importOld() {
      let old = [];
      try {
        const parsed = localStorage.getItem(IMPORTED_KEY) ? [] : JSON.parse(localStorage.getItem(LOG_KEY));
        if (Array.isArray(parsed)) old = parsed;
      } catch {}
      if (!old.length) return;
      await importSeen(old);
      try { localStorage.setItem(IMPORTED_KEY, String(Date.now())); } catch {}
    },
  },
  cache: logCache(BOOK_KEY),
  // Only where the device really is: not the place shown, which may be one picked on the map.
  where: () => {
    const { station, exampleLocation, settings, alert } = store.get();
    return settings.place?.kind === 'picked' || alert?.state === 'preview' || !(station || exampleLocation) ? null : placeFrom(lastFix(), station);
  },
});
let started = false;
// log: every sighting, newest first. seen: a Set of every hex ever spotted. spotted(f): the
// sighting of f's current encounter, or null. toggle(f): mark or take back that one sighting.
// f: the selected snapshot or a pass row. removePlace(id): forget where you stood for that one.
export function useLog() {
  useEffect(() => {
    if (started) return;
    started = true;
    logbook.load();
    addEventListener('online', () => logbook.load());
  }, []);
  return useSyncExternalStore(logbook.subscribe, logbook.get);
}

// While shown, a mark can say where you stood, if this device may tell (place.js).
export const useWhereabouts = () => useEffect(keepLocating, []);

// One aircraft's passes over home: { hex, visits: { count, first, last } }, null while loading.
export function useProfile(hex) {
  const [profile, setProfile] = useState(null);
  useEffect(() => {
    if (!hex) return;
    let live = true;
    readProfile(hex).then((p) => live && setProfile(p), (e) => console.warn(e.message));
    return () => { live = false; };
  }, [hex]);
  return hex && profile?.hex === hex.toLowerCase() ? profile : null;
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

// An element's width in px, for drawings that fill it: [ref, width].
export function useWidth() {
  const ref = useRef(null), [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}
