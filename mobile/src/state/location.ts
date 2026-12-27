import * as Location from 'expo-location';
import { AppState, type NativeEventSubscription } from 'react-native';
import { chooseHere, chooseHome, choosePoint, knownHome, newWhere, onFix, onTime, showHere, useAnyway, type Point, type Where } from '../lib/place';
import { settings } from './settings';

// iOS location for src/lib/place.ts, only while the app is in front. Nothing here is sent anywhere;
// the engine decides whether the server needs a point at all.
const AWAY_MS = 15 * 60000; // longer than this out of the app: back to automatic
export type Access = { status: 'checking' | 'unknown' | 'granted' | 'denied' | 'off'; reduced: boolean; canAsk: boolean };

export function createLocation({ home, now }: { home: Point; now: () => number }) {
  let access: Access = { status: 'checking', reduced: false, canAsk: true };
  let where = newWhere(settings.get().place === 'home' ? 'home' : 'auto', now(), true);
  let watch: Location.LocationSubscription | null = null, watching = '', silent = false, front = true, precise = false, touching = false, leftAt = 0, closed = false;
  let timer: ReturnType<typeof setInterval> | null = null, sub: NativeEventSubscription | null = null;
  const subs = new Set<() => void>();
  let state = { where, access };
  const set = (w: Where, a = access) => {
    if (w === where && a === access) return;
    where = w; access = a; state = { where, access };
    subs.forEach((fn) => fn());
    void listen();
  };

  // How closely to listen: a balcony hardly moves, a walk does, and pointing wants the best there is.
  function plan() {
    if (!front || access.status !== 'granted' || where.mode === 'picked') return '';
    // While moving quickly every fix counts: one that has stopped sends no more 25 m steps to say so.
    if (precise || !where.fix || where.fast.on) return 'high';
    if (where.mode === 'home' || knownHome(where)) return 'still';
    return 'walk';
  }
  async function listen() {
    const want = plan();
    if (want === watching || closed) return;
    watching = want;
    watch?.remove(); watch = null;
    silent = true; // until this watch has spoken, what is known may be from before a break
    if (!want) return;
    const options = want === 'high' ? { accuracy: Location.Accuracy.High, distanceInterval: 0 }
      : want === 'walk' ? { accuracy: Location.Accuracy.High, distanceInterval: 25 } : { accuracy: Location.Accuracy.Balanced, distanceInterval: 50 };
    try {
      const w = await Location.watchPositionAsync(options, (p) => {
        // The phone's own clock dates the fix; the rest of the app runs on the server's.
        silent = false;
        const at = now() - Math.max(0, Date.now() - p.timestamp);
        set(onFix(where, { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy ?? Infinity, at, speed: p.coords.speed, reduced: access.reduced }, home, now(), touching));
      }, () => { silent = true; });
      if (watching === want && !closed) watch = w; else w.remove();
    } catch (e) { console.warn('location', e); if (watching === want) watching = ''; }
  }
  async function check(ask = false): Promise<Access> {
    try {
      const p = ask ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
      const on = await Location.hasServicesEnabledAsync(), reduced = (p as any).ios?.accuracy === 'reduced';
      return { status: !on ? 'off' : p.granted ? 'granted' : p.canAskAgain ? 'unknown' : 'denied', reduced, canAsk: p.canAskAgain };
    } catch { return { status: 'denied', reduced: false, canAsk: false }; }
  }
  const auto = (a: Access) => set(where.mode === 'auto' ? newWhere('auto', now(), a.status === 'granted') : where, a);

  return {
    get: () => state,
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
    async start() {
      auto(await check());
      timer = setInterval(() => {
        // iOS is told to speak up after 25 or 50 m, so hearing nothing means still being there.
        if (watch && !silent && where.fix) { where = { ...where, held: now() }; state = { where, access }; }
        set(onTime(where, now()));
      }, 1000);
      sub = AppState.addEventListener('change', async (s) => {
        if (s === 'active' && !front) {
          front = true;
          const a = await check(), long = now() - leftAt > AWAY_MS;
          // A chosen viewpoint is for this outing. Home without a permission stays home.
          if (long && where.mode !== 'auto' && !(where.mode === 'home' && settings.get().place === 'home')) set(newWhere('auto', now(), a.status === 'granted'), a);
          else if (long && where.mode === 'auto') auto(a);
          else if (a.status !== access.status || a.reduced !== access.reduced) auto(a);
          void listen();
        } else if (s === 'background') { front = false; leftAt = now(); void listen(); }
      });
    },
    // Only from a button: asks iOS, once.
    // once: for this look only, what is set stays.
    async useMine(once = false): Promise<Access> {
      const a = await check(true);
      if (a.status === 'granted') { if (!once) settings.set({ place: 'auto' }); set(chooseHere(where, home, now(), true), a); } else set(where.place.kind === 'finding' ? newWhere('auto', now(), false) : where, a);
      return a;
    },
    // True north needs the permission too, whatever place is chosen. Where you stand stays as it is.
    async allow(): Promise<Access> { const a = await check(true); set(where.mode === 'auto' && where.place.kind === 'home' ? chooseHome(where) : where, a); return a; },
    useHome(keep: boolean) { if (keep) settings.set({ place: 'home' }); set(chooseHome(where)); },
    atHome() { set({ ...chooseHome(where), place: { kind: 'home', why: 'fix', approximate: false } }); }, // "I'm at home"
    usePoint: (p: Point) => set(choosePoint(where, p)),
    restore: (w: Where) => set(w),
    useAnyway: () => set(useAnyway(where, home)),
    showHere: () => set(showHere(where)),
    retry() { set({ ...newWhere('auto', now(), access.status === 'granted') }); },
    setPrecise(on: boolean) { precise = on; void listen(); },
    setTouching(on: boolean) { touching = on; },
    async refresh() { const a = await check(); if (a.status !== access.status || a.reduced !== access.reduced) auto(a); return a; },
    close() { closed = true; if (timer) clearInterval(timer); sub?.remove(); watch?.remove(); subs.clear(); },
  };
}
export type LocationSource = ReturnType<typeof createLocation>;
