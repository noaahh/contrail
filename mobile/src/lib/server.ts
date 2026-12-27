import { createApi } from '@core/api.js';

// What someone types as their server, as the origin to talk to. null: not an HTTPS address.
// A name alone, with or without a port, is taken as HTTPS; another scheme never is.
export function parseServer(text: string): string | null {
  let t = text.trim();
  if (!t || /\s/.test(t)) return null;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?\/*$/i.test(t)) t = `https://${t}`;
  let url: URL;
  try { url = new URL(t); } catch { return null; }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
  if (url.pathname.replace(/\/+$/, '') || url.search || url.hash) return null; // the server sits at the root
  return url.origin;
}
export const hostOf = (origin: string) => origin.replace(/^https?:\/\//, '');

export type Config = {
  location: { lat: number; lon: number; alt: number | null; eyeHeightM: number };
  radiusNm: number;
  blocked: [number, number, number][];
  elevation: { url: string; maximumLevel: number; datum?: string } | null;
  nearHomeNm?: number; // within this home's feed covers a place (core/place.js)
  airports: any[];
  timeZone: string | null; // home's
  map: any;
};
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

// GET /api/config, checked: this address may belong to something else entirely.
export function readConfig(v: any): Config | null {
  const l = v?.location;
  if (!num(l?.lat, -90, 90) || !num(l?.lon, -180, 180) || !num(v.radiusNm, 1, 500)) return null;
  const e = v.elevation;
  const blocked = Array.isArray(v.blocked) ? v.blocked : [];
  if (!blocked.every((b: unknown) => Array.isArray(b) && b.length === 3 && b.every((x) => num(x, 0, 360)))) return null;
  return {
    location: { lat: l.lat, lon: l.lon, alt: num(l.alt, -500, 9000) ? l.alt : null, eyeHeightM: num(l.eyeHeightM, 0, 1000) ? l.eyeHeightM : 1.7 },
    radiusNm: v.radiusNm, blocked,
    elevation: typeof e?.url === 'string' && num(e.maximumLevel, 1, 20) ? { url: e.url, maximumLevel: e.maximumLevel, datum: e.datum } : null,
    nearHomeNm: num(v.nearHomeNm, 0, 500) ? v.nearHomeNm : undefined,
    timeZone: typeof v.timeZone === 'string' ? v.timeZone : null, airports: Array.isArray(v.airports) ? v.airports : [], map: v.map ?? null,
  };
}

export type Check = { ok: true; origin: string; config: Config } | { ok: false; why: 'address' | 'unreachable' | 'unsupported' };

// Is there a Contrail server at this address, and can this app use it? An empty sky is fine.
export async function checkServer(text: string, api: (origin: string) => any = createApi): Promise<Check> {
  const origin = parseServer(text);
  if (!origin) return { ok: false, why: 'address' };
  const { readConfig: getConfig, readAircraft } = api(origin);
  try {
    const [config, feed] = await Promise.all([getConfig(), readAircraft()]);
    const c = readConfig(config);
    return c && Array.isArray(feed?.ac) && Number.isFinite(feed.now) ? { ok: true, origin, config: c } : { ok: false, why: 'unsupported' };
  } catch (e: any) {
    // It answered, but not as Contrail does: an error status, or a page instead of JSON.
    return { ok: false, why: (e?.status >= 400 && e.status < 500) || e instanceof SyntaxError ? 'unsupported' : 'unreachable' };
  }
}
