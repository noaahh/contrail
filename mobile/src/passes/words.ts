import { direction, height } from '@core/words.js';

// The app's sentences about time, direction and height. Directions and heights come from core/words.js.
export type Where = { bearing: number; elevation: number };

export const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const SHORT = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const sector = (bearing: number) => Math.round((((bearing % 360) + 360) % 360) / 45) % 8;
export const compass = (bearing: number) => SHORT[sector(bearing)];

export const NEAR_MS = 5 * 60000; // closer than this the seconds mean something
const clock = (ms: number) => { const s = Math.ceil(Math.max(0, ms) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// "in 3:41" within five minutes, "in about 8 min" further out. Never negative.
export const inTime = (ms: number) => (ms <= NEAR_MS ? `in ${clock(ms)}` : `in about ${Math.round(ms / 60000)} min`);

const OVERHEAD = 70; // above this a compass direction is no help
export const overhead = (w: Where) => w.elevation > OVERHEAD;
export const from = (w: Where) => (overhead(w) ? 'Almost straight overhead' : `From the ${direction(w.bearing)} · ${height(w.elevation, true)}`);
export const at = (w: Where) => (overhead(w) ? 'Almost straight overhead' : `${cap(direction(w.bearing))} · ${height(w.elevation, true)}`);
export const look = (w: Where, when = '') => {
  const s = overhead(w) ? 'look almost straight overhead.' : `look ${direction(w.bearing)}, ${height(w.elevation)}.`;
  return when ? `${cap(when)}, ${s}` : cap(s);
};

const MOVING: Record<string, string> = { left: 'Moving left', right: 'Moving right', towards: 'Coming towards you', away: 'Flying away from you' };
export const moving = (m: string | null) => (m ? MOVING[m] : null);

export type Route = { origin?: string | null; destination?: string | null; originCity?: string | null; destinationCity?: string | null; callsign?: string | null; registration?: string | null; fit?: Fit };
// Whether the plane flies the way its callsign says (core's routeFit). null: cannot be told.
export type Fit = 'ok' | 'position' | 'away' | 'climbing' | null;
export const inDoubt = (r: Route) => !!r.fit && r.fit !== 'ok';
// "Zurich (ZRH)", or the one that is known.
export const end = (city?: string | null, code?: string | null) => (city && code ? `${city} (${code})` : city ?? code ?? null);
// "Madrid to Zurich", "To Zurich", "From Madrid" or null. One in doubt is only a possible route.
export const cities = (r: Route) => {
  const { originCity: a, destinationCity: b } = r;
  if (inDoubt(r)) return `Possible route · ${r.origin ?? a} to ${r.destination ?? b}`;
  return a && b ? `${a} to ${b}` : b ? `To ${b}` : a ? `From ${a}` : null;
};
export const routeLine = (r: Route) => [cities(r), inDoubt(r) ? null : r.callsign || r.registration].filter(Boolean).join(' · ') || 'Route unknown';
