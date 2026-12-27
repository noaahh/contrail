// Why the traffic is where it is, in a sentence: which way the nearest airport lands and the
// wind behind it. airports: the server's runway and weather summary (server/airports.js).
import { direction } from '../core/words.js';
import { placeName } from '../core/names.js';

const strength = (kt) => (kt < 8 ? 'light' : kt < 16 ? 'moderate' : kt < 25 ? 'strong' : 'stormy');

// "light west wind", "calm", or null without a METAR.
export function windWords(m) {
  if (!m) return null;
  if (!m.wspd) return 'calm';
  const gusts = m.wgst && m.wgst - m.wspd >= 10 ? ', gusty' : '';
  return Number.isFinite(m.wdir) ? `${strength(m.wspd)} ${direction(m.wdir)} wind${gusts}` : `${strength(m.wspd)} variable wind${gusts}`;
}

// The weather that matters to someone looking up: rain, snow, fog, storms.
export function skyWords(m) {
  const wx = m?.wx ?? '';
  if (/TS/.test(wx)) return 'thunderstorms around';
  const light = /(^|\s)-/.test(wx) ? 'light ' : /\+/.test(wx) ? 'heavy ' : '';
  if (/SN/.test(wx)) return `${light}snow`;
  if (/RA|DZ/.test(wx)) return `${light}rain`;
  if (/FG/.test(wx)) return 'fog';
  if (/BR|HZ/.test(wx)) return 'hazy';
  return null;
}

export const timeOfDay = (hour) => (hour >= 5 && hour < 12 ? 'this morning' : hour < 18 && hour >= 12 ? 'this afternoon' : hour >= 18 && hour < 21 ? 'this evening' : 'tonight');

const runwayHeading = (ap, id) => ap.runways?.find((r) => r.id === id)?.hdg;

// The airport the sentence is about: the first one (nearest, or listed first) with runway use or weather.
const pick = (airports) => airports?.find((a) => a.landing?.length) ?? airports?.find((a) => a.metar);

// The pill: "Zurich lands from the east tonight · light west wind". null hides it.
export function conditions(airports, { hour = new Date().getHours() } = {}) {
  const ap = pick(airports);
  if (!ap) return null;
  const place = placeName(ap.name), hdg = runwayHeading(ap, ap.landing?.[0]?.id);
  const wind = windWords(ap.metar), sky = skyWords(ap.metar);
  if (hdg == null) return wind ? [`${cap(wind)} at ${place}`, sky].filter(Boolean).join(' · ') : null;
  return [`${place} lands from the ${direction(hdg + 180)} ${timeOfDay(hour)}`, wind, sky].filter(Boolean).join(' · ');
}

// The longer version for Tonight and the menu: landing and departing, then the weather.
export function conditionsSummary(airports) {
  const ap = pick(airports);
  if (!ap) return null;
  const place = placeName(ap.name), land = runwayHeading(ap, ap.landing?.[0]?.id), dep = runwayHeading(ap, ap.departing?.[0]?.id);
  const use = land != null
    ? `${place} is landing from the ${direction(land + 180)}${dep != null ? ` and departing to the ${direction(dep)}` : ''}.`
    : dep != null ? `${place} is departing to the ${direction(dep)}.` : `No runway traffic seen at ${place} in the last 15 minutes.`;
  const m = ap.metar, weather = [windWords(m), skyWords(m)].filter(Boolean).join(', ');
  return weather ? `${use} ${cap(weather)}.` : use;
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
