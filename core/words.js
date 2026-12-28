// Plain words for what is in the sky: names, directions, how high to look, when. Numbers stay
// available elsewhere (the flight data line); these are what a person standing outside would say.
import { airlineName, typeNames } from './names.js';
import { mmss } from './time.js';

const DIRS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'];
export const norm = (deg) => ((deg % 360) + 360) % 360;
export const sector = (deg) => Math.round(norm(deg) / 45) % 8; // 0 is north, clockwise
export const direction = (deg) => DIRS[sector(deg)];
export const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg) => POINTS[sector(deg)];
export const cap = (s) => s[0].toUpperCase() + s.slice(1);

// How high to look, from the elevation angle in degrees. From OVERHEAD up a direction is no help.
export const OVERHEAD = 70;
const HEIGHTS = [
  [5, 'just above the horizon', 'on the horizon'],
  [15, 'low on the horizon', 'low'],
  [30, 'low in the sky', 'low'],
  [50, 'about halfway up the sky', 'halfway up'],
  [OVERHEAD, 'high in the sky', 'high'],
  [Infinity, 'almost straight overhead', 'overhead'],
];
export const height = (elev, short = false) => HEIGHTS.find(([max]) => elev < max)[short ? 2 : 1];

export const km = (m) => (m < 950 ? `${Math.max(100, Math.round(m / 100) * 100)} m` : m < 10000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`);

// "340 m from home", "2.4 km from home", "310 km from home".
export const fromHomeText = (m) => `${m < 950 ? `${Math.round(m / 10) * 10} m` : km(m)} from home`;

// Seconds until something: "now", "1:38", or "about 12 min" when far off or only roughly known.
export function countdown(s, approx = false) {
  if (s < 30) return 'now';
  if (approx || s >= 600) return `about ${Math.round(s / 60)} min`;
  return mmss(s);
}
// The same with its preposition, for inside a sentence: "now", "in 1:38", "in about 12 min".
// Never "in now".
export function inTime(s, approx = false) {
  const when = countdown(s, approx);
  return when === 'now' ? when : `in ${when}`;
}

// "Swiss A220", "Cessna 172", "Swiss flight", or the callsign, registration, "Unknown aircraft".
// a: { callsign, airline (route data), type (ICAO), model, desc, registration }
export function aircraftName(a) {
  const airline = airlineName(a.callsign, a.airline), type = typeNames(a.type, a.model, a.desc);
  if (airline && type) return `${airline} ${type.short}`;
  if (type) return type.full;
  if (airline) return `${airline} flight`;
  return a.callsign?.trim() || a.registration || 'Unknown aircraft';
}

// "Madrid to Zurich", "To Zurich", "From Madrid", or null.
export const routeWords = (from, to) => (from && to ? `${from} to ${to}` : to ? `To ${to}` : from ? `From ${from}` : null);

// What the plane is doing, from its route and vertical rate. vs: ft/min, altFt: pressure altitude.
export function phase({ vs = 0, altFt, progress, origin, destination }) {
  if (vs > 300 && altFt < 15000 && origin && (progress ?? 0) < 0.2) return `Climbing out of ${origin}`;
  if (vs < -300 && altFt < 15000 && destination && (progress ?? 1) > 0.8) return `On its way down to ${destination}`;
  if (vs > 300) return 'Climbing';
  if (vs < -300) return 'Descending';
  if (altFt >= 25000) return 'Cruising high';
  if (altFt != null && altFt < 5000) return 'Flying low';
  return 'Cruising';
}

// "15 km east of you and low on the horizon". Within a kilometre it is "right above you" only
// when it really is high up; a low plane that close is "close by".
export function whereNow({ dist, bearing, elevation }) {
  if (dist < 1000) return elevation >= OVERHEAD ? 'right above you' : `close by, ${height(elevation)}`;
  return `${km(dist)} ${direction(bearing)} of you and ${height(elevation)}`;
}

// The one sentence on the plane card. s: the scene's selected snapshot (store.js).
export function planeSentence(s) {
  const r = s.route && s.route !== 'error' ? s.route : null;
  const doing = phase({ vs: s.vs, altFt: s.altFt, progress: r?.progress, origin: r?.origin.city, destination: r?.destination.city });
  const first = `${doing}, ${whereNow(s.now)}.`;
  if (s.closest) {
    const c = s.closest, when = inTime(c.t);
    // At its closest, where it passes is where it is: the first half of the sentence says it.
    if (when === 'now') return `${first} This is as close as it comes.`;
    return `${first} It passes ${km(c.dist)} to your ${direction(c.bearing)} ${when}, ${height(c.elevation)}.`;
  }
  if (s.approaching === false) return `${first} It is moving away from you.`;
  return first;
}

// When a chosen plane can be seen well, under that sentence. window: the tracker's, null without one.
export function sightSentence(window, hidden) {
  if (!window) return hidden === 'hill' ? 'Your hills hide it.' : hidden ? 'Out of sight from here.' : null;
  if (window.start >= 30) return `Well in sight ${inTime(window.start)}, for ${countdown(Math.max(30, window.end - window.start))}.`;
  return window.end < 30 ? 'Well in sight only a moment longer.' : `Well in sight for another ${countdown(window.end)}.`;
}

// The "Next over you" card. p: a row of store.passes.
export const lookFor = (p) => p.window ? { ...p, t: p.window.best, bearing: p.window.bearing, elevation: p.window.elevation } : p;

export function nextTitle(p) {
  const when = inTime(p.t, p.approx);
  return when === 'now' ? `${p.name}, passing now` : `${p.name} ${when}`;
}
export function nextSentence(p) {
  const from = p.from == null ? '' : `From the ${direction(p.from)}, `;
  const how = from ? height(p.elevation) : cap(height(p.elevation));
  return `${from}${how}.${p.dest ? ` ${p.dest} bound.` : ''}${p.sunlit ? ' Still in sunlight up there.' : ''}`;
}
// One line of the list under it: where in your sky.
export const passWhere = (p) => `${cap(direction(p.bearing))}, ${height(p.elevation, true)}`;

// The data behind the words, in one line: "FL114 · 293 kt · climbing 2,400 fpm · track 235°"
export const number = new Intl.NumberFormat('en');
export function dataLine(s) {
  const vs = Math.round((s.vs ?? 0) / 100) * 100;
  return [
    s.level,
    s.gs != null && `${Math.round(s.gs)} kt`,
    vs > 0 ? `climbing ${number.format(vs)} fpm` : vs < 0 ? `descending ${number.format(-vs)} fpm` : 'level',
    s.track != null && `track ${Math.round(s.track)}°`,
  ].filter(Boolean).join(' · ');
}

// "0.4 s", "12 s", "3 min"
export const age = (ms) => { const s = Math.max(0, ms) / 1000; return s < 9.95 ? `${s.toFixed(1)} s` : s < 99.5 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`; };
export const metres = (m) => (m < 1 ? 'under 1 m' : m < 995 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
