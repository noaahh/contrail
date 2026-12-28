import { mmss } from '@core/time.js';
import { cap, direction, height, OVERHEAD, routeWords } from '@core/words.js';

// The app's sentences about time, direction and height. Directions and heights come from core/words.js.
export type Where = { bearing: number; elevation: number };

export const NEAR_MS = 5 * 60000; // closer than this the seconds mean something
// "in 3:41" within five minutes, "in about 8 min" further out. Never negative.
export const inTime = (ms: number) => (ms <= NEAR_MS ? `in ${mmss(Math.ceil(Math.max(0, ms) / 1000))}` : `in about ${Math.round(ms / 60000)} min`);

export const overhead = (w: Where) => w.elevation >= OVERHEAD;
export const from = (w: Where) => (overhead(w) ? 'Almost straight overhead' : `From the ${direction(w.bearing)} · ${height(w.elevation, true)}`);
export const at = (w: Where) => (overhead(w) ? 'Almost straight overhead' : `${cap(direction(w.bearing))} · ${height(w.elevation, true)}`);
// The same as a sentence of its own: "high" and "low" alone say too little.
export const stands = (w: Where) => String(height(w.elevation, true)).replace(/^(low|high)$/, '$1 in the sky');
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
  return routeWords(a, b) as string | null;
};
export const routeLine = (r: Route) => [cities(r), inDoubt(r) ? null : r.callsign || r.registration].filter(Boolean).join(' · ') || 'Route unknown';
