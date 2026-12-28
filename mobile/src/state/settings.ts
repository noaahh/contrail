import { useSyncExternalStore } from 'react';
import { storage } from '../lib/storage';

// What is set on this phone. Nothing here goes to the server.
export type Landmark = { name: string; bearing: number };
export type Settings = {
  server: string | null;
  follow: boolean | null;     // look around with the phone; only false is off
  correction: number;         // degrees added to the compass
  lowPower: boolean; taps: boolean; minElev: number;
  eyeHome: number | null;     // null: as the server is set up
  eyeAway: number;
  place: 'auto' | 'home' | null; // null: not asked yet
  heading: number;            // where the sky was last left facing
  landmarks: Landmark[];
};
const DEFAULTS: Settings = { server: null, follow: null, correction: 0, lowPower: false, taps: true, minElev: 10, eyeHome: null, eyeAway: 1.7, place: null, heading: 180, landmarks: [] };
const read = (): Settings => { try { return { ...DEFAULTS, ...JSON.parse(storage.get('settings') ?? '{}') }; } catch { return DEFAULTS; } };

let now = read();
const subs = new Set<() => void>();
export const settings = {
  get: () => now,
  set(change: Partial<Settings>) {
    now = { ...now, ...change };
    try { storage.set('settings', JSON.stringify(now)); } catch (e) { console.warn('settings not saved', e); }
    subs.forEach((fn) => fn());
  },
  subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
};
export const useSettings = () => useSyncExternalStore(settings.subscribe, settings.get, settings.get);
