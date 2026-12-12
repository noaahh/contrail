// The sky after sunset for someone watching planes: how long planes at each height stay in
// sunlight once the sun has set on the ground, and whether they draw contrails. Pure functions;
// src/ui/SkyConditions.jsx shows them. Times are epoch ms, angles degrees, heights metres.
import { HORIZON, sunPosition, sunTimes } from './sun.js';
import { km } from './words.js';

const RAD = Math.PI / 180, R_EARTH = 6371000, MIN = 60000;

// --- Sunlit planes ---

// From height h the horizon dips by acos(R / (R + h)), so a plane up there still sees the sun
// while the sun is that much further below the ground's horizon (as sun.js sunlitAbove).
export const dipDeg = (h) => Math.acos(R_EARTH / (R_EARTH + h)) / RAD;

// The lowest height still in sunlight: 0 while the sun is up, Infinity once it is far down.
export function shadowHeightM(sunAlt) {
  if (sunAlt >= HORIZON.sun) return 0;
  const d = (HORIZON.sun - sunAlt) * RAD;
  return d >= Math.PI / 2 ? Infinity : R_EARTH / Math.cos(d) - R_EARTH;
}

// Climbing out, on the way down, and cruising: heights above you.
export const HEIGHTS = [2000, 5000, 8000, 11000];

// For each height, when planes there pass into the Earth's shadow after `sunset`: [{ heightM,
// until }], until null when the sun never gets that low within maxMs (a light summer night far north).
// ponytail: minute steps over the plane overhead, a plane far off toward the sun stays lit a little longer.
export function litWindows(sunset, lat, lon, heights = HEIGHTS, maxMs = 4 * 3600000) {
  const out = heights.map((heightM) => ({ heightM, until: null, below: HORIZON.sun - dipDeg(heightM) }));
  for (let t = sunset; t <= sunset + maxMs && out.some((w) => w.until == null); t += MIN) {
    const alt = sunPosition(t, lat, lon).altitude;
    for (const w of out) if (w.until == null && alt <= w.below) w.until = t;
  }
  return out.map(({ heightM, until }) => ({ heightM, until }));
}

// Everything the chart and its sentence need for the evening of the local day around `now`.
// fmt formats epoch ms as a clock time.
export function eveningLight(now, lat, lon, fmt) {
  const noon = new Date(now); noon.setHours(12, 0, 0, 0);
  const day = sunTimes(noon.getTime(), lat, lon);
  if (day.sunset == null) {
    const up = sunPosition(day.noon, lat, lon).altitude > 0;
    return { sunset: null, line: up ? 'The sun does not set tonight, so planes stay in sunlight all night.' : 'The sun stays down today, so planes show only their lights.' };
  }
  const windows = litWindows(day.sunset, lat, lon), top = windows.at(-1);
  const start = day.sunset;
  const end = Math.min(start + 3 * 3600000, Math.max(top.until ?? Infinity, day.civilDusk ?? 0) + 5 * MIN);
  const pct = (t) => Math.max(0, Math.min(100, ((t - start) / (end - start)) * 100));
  const shadow = shadowHeightM(sunPosition(now, lat, lon).altitude);
  const cruiseUntil = top.until ? `until about ${fmt(top.until)}` : 'late into the night';
  let line;
  if (now < start) line = `Sunset at ${fmt(start)}. Planes at cruise height stay in sunlight ${cruiseUntil}, bright against the dusk.`;
  else if (shadow < top.heightM) line = `The sun has set, but planes above ${km(shadow)} still catch it. At cruise height that lasts ${cruiseUntil}.`;
  else line = `Every plane is in the Earth's shadow now, so you see their lights.${top.until ? ` Cruise height went dark at ${fmt(top.until)}.` : ''}`;
  return {
    sunset: start, line, end,
    rows: windows.map((w) => ({ heightM: w.heightM, until: w.until, width: w.until ? pct(w.until) : 100 })),
    civil: day.civilDusk ? pct(day.civilDusk) : 100,
    nautical: day.nauticalDusk ? pct(day.nauticalDusk) : 100,
    now: now >= start && now <= end ? pct(now) : null,
  };
}

// --- Contrails: the Schmidt-Appleman criterion (Schumann 1996, Meteorol. Z. 5, 4-23) ---

// Kerosene: water vapour per kg burnt, heat of combustion. Air: specific heat, water/air molar mass.
const EI_H2O = 1.25, Q = 43.2e6, CP = 1004, EPS = 0.622;
// Overall propulsion efficiency of today's airliners. Older engines (0.3) need colder air.
export const ETA = 0.35;
const BORDER_K = 2;     // within this of the threshold some planes draw trails and others do not
const LINGER_RHI = 100; // % over ice: trails persist only in ice-supersaturated air

// Saturation vapour pressure in Pa over water and over ice (Magnus, Alduchov and Eskridge 1996).
const eWater = (t) => 610.94 * Math.exp((17.625 * t) / (t + 243.04));
const eIce = (t) => 611.21 * Math.exp((22.587 * t) / (t + 273.86));
const dWater = (t) => (eWater(t) * 17.625 * 243.04) / (t + 243.04) ** 2;

// Slope in Pa/K of the line the exhaust follows as it mixes into air at pressure hPa.
export const mixingSlope = (hPa, eta = ETA) => (EI_H2O * CP * hPa * 100) / (EPS * Q * (1 - eta));

// The threshold in °C for saturated air: where the saturation curve over water has that slope.
export function thresholdC(hPa, eta = ETA) {
  const G = mixingSlope(hPa, eta);
  let lo = -100, hi = 0;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (dWater(mid) < G) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

// The warmest air in °C that still makes a trail, for relative humidity rh (% over water).
export function criticalC(hPa, rh, eta = ETA) {
  const G = mixingSlope(hPa, eta), tm = thresholdC(hPa, eta), u = Math.min(Math.max(rh, 0), 100) / 100;
  let t = tm;
  for (let i = 0; i < 40; i++) t = tm - (eWater(tm) - u * eWater(t)) / G;
  return t;
}

// One pressure level of the forecast: { hPa, tempC, rh (% over water), heightM } ->
// kind: 'none' | 'borderline' | 'short' | 'lingering'.
// ponytail: assumes the forecast's humidity is over water, as is the convention.
export function contrailAt({ hPa, tempC, rh, heightM }) {
  const margin = criticalC(hPa, rh) - tempC; // K colder than needed
  const rhIce = (rh * eWater(tempC)) / eIce(tempC);
  const kind = margin < -BORDER_K ? 'none' : margin <= BORDER_K ? 'borderline' : rhIce >= LINGER_RHI ? 'lingering' : 'short';
  return { hPa, heightM, tempC, rhIce: Math.round(rhIce), margin, kind };
}

const RANK = ['none', 'borderline', 'short', 'lingering'];
// Worded as estimates: the forecast and the engines both vary.
const LEVEL_WORDS = { none: 'probably no trails', borderline: 'borderline', short: 'short trails likely', lingering: 'trails may linger' };
const HEADLINE = {
  none: 'Probably too warm up high for contrails.',
  borderline: 'Borderline for contrails. Some planes may draw them and others not.',
  short: 'Contrails look likely, probably short ones that fade quickly.',
  lingering: 'Contrails look likely, and they may linger and spread.',
};
const LATER = { none: 'probably too warm for trails', borderline: 'borderline for trails', short: 'short trails look likely', lingering: 'lasting trails look likely' };
const deg = (t) => `${t < 0 ? '−' : ''}${Math.abs(Math.round(t))}°C`;

// The strongest kind at any level of one forecast hour.
const strongest = (levels) => levels.reduce((a, l) => (RANK.indexOf(l.kind) > RANK.indexOf(a) ? l.kind : a), 'none');

// The outlook from the server's hours ([{ t, levels }], src: server/upper-air.js) at `now`:
// { kind, headline, levels: [{ label, kind }], later, at } or null without a usable hour.
export function contrailOutlook(hours, now, fmt) {
  const usable = (hours ?? []).filter((h) => h.levels?.length);
  const i = usable.findLastIndex((h) => h.t <= now + 30 * MIN);
  if (i < 0) return null;
  const rated = usable.slice(i).filter((h) => h.t <= now + 12 * 3600000).map((h) => ({ t: h.t, levels: h.levels.map(contrailAt) }));
  const kind = strongest(rated[0].levels);
  const change = rated.find((h) => strongest(h.levels) !== kind);
  return {
    kind, headline: HEADLINE[kind], at: rated[0].t,
    levels: rated[0].levels.map((l) => ({ hPa: l.hPa, kind: l.kind, label: `${km(l.heightM)} up, ${deg(l.tempC)}, ${LEVEL_WORDS[l.kind]}` })),
    later: change ? `From about ${fmt(change.t)}, ${LATER[strongest(change.levels)]}.` : null,
  };
}
