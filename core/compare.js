// The same planes as each source has them, before they are merged: what the server sends from
// GET /api/compare, and how the page sorts, filters and words it.
import { distance } from './geo.js';
import { reckon, toFix } from './tracker.js';

// How far apart two sources have a plane, in m, with the older position moved on to the time of the
// newer one: otherwise ten seconds of flight would look like an error of two kilometres. null when it
// cannot be moved on (no speed or course).
export function apart(a, b) {
  if (a.pos_at > b.pos_at) return apart(b, a);
  const from = toFix(a), to = toFix(b);
  if (!from || !to || (!from.known && a.pos_at !== b.pos_at)) return null;
  return distance(reckon(from, b.pos_at), to);
}

// What a source has of a plane.
export const stateOf = (cell) => (!cell ? 'none' : cell.posAt != null ? 'placed' : 'heard');

// ids: { own: [...], others: [...] }, the source ids. Every plane is in exactly one group.
export const GROUPS = [
  { key: 'both', name: 'You and the network' },
  { key: 'yours', name: 'Only you' },
  { key: 'theirs', name: 'Only the network' },
];
export function groupOf(plane, sources) {
  const has = (own) => sources.some((s) => s.own === own && plane.by[s.id]);
  return has(true) ? (has(false) ? 'both' : 'yours') : 'theirs';
}
export const unplaced = (plane) => plane.from == null && Object.values(plane.by).every((c) => c.posAt == null);

const cs = (p) => p.callsign ?? p.hex;
const VALUES = {
  plane: cs, type: (p) => p.type ?? null, dist: (p) => p.dist, alt: (p) => (p.alt === 'ground' ? 0 : p.alt), el: (p) => p.el, apart: (p) => p.apart, from: (p) => p.from,
};
// key: one of the above, or "<field>:<source id>" for a source's own column (posAt, heardAt, level,
// messages). Without a value last, whichever way it is sorted. Times sort by age: up means newest first.
export function sortPlanes(planes, { key, down }) {
  const [field, id] = key.split(/:(.*)/s);
  const value = id != null ? (p) => { const v = p.by[id]?.[field]; return v == null ? null : /At$/.test(field) ? -v : v; } : VALUES[field];
  return [...planes].sort((a, b) => {
    const x = value(a), y = value(b);
    if (x == null || y == null) return (x == null) - (y == null) || (a.hex < b.hex ? -1 : 1);
    const d = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return (down ? -d : d) || (a.hex < b.hex ? -1 : 1);
  });
}
// The order someone is reading in, kept: rows that are still there stay put, new ones go to the end.
export function keepOrder(planes, order) {
  const at = new Map(order.map((hex, i) => [hex, i]));
  return planes.map((p, i) => [at.get(p.hex) ?? order.length + i, p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p);
}
export function matches(plane, words) {
  const w = words.trim().toLowerCase();
  return !w || [plane.callsign, plane.hex, plane.registration, plane.type].some((v) => v?.toLowerCase().includes(w));
}

// readsb's `type`, in words.
const VIA = {
  adsb_icao: 'ADS-B', adsb_icao_nt: 'ADS-B, no transponder', adsr_icao: 'ADS-R', tisb_icao: 'TIS-B', adsb_other: 'ADS-B, other address',
  adsr_other: 'ADS-R, other address', tisb_other: 'TIS-B, other address', tisb_trackfile: 'TIS-B, radar track', adsc: 'ADS-C', mlat: 'MLAT', mode_s: 'Mode S', other: 'Other',
};
export const viaWords = (via) => (via == null ? null : VIA[via] ?? via);
// "0.4 s", "12 s", "3 min"
export const age = (ms) => { const s = Math.max(0, ms) / 1000; return s < 9.95 ? `${s.toFixed(1)} s` : s < 99.5 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`; };
export const metres = (m) => (m < 1 ? 'under 1 m' : m < 995 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

// Why the sky has this position and not the other: one sentence.
export function whyFrom(plane, now) {
  const placed = Object.entries(plane.by).filter(([, c]) => c.posAt != null).sort((a, b) => b[1].posAt - a[1].posAt);
  if (!placed.length) return 'Nobody knows where it is: it sends no position, so it is not in the sky or on the map.';
  if (plane.from == null) return 'It is too far away to be drawn.';
  const other = placed.find(([id]) => id !== plane.from);
  if (!other) return `Only ${plane.from} knows where it is.`;
  const mine = plane.by[plane.from], ahead = mine.posAt - other[1].posAt;
  return ahead > 0
    ? `The sky draws it from ${plane.from}, whose position is ${age(ahead)} newer than that of ${other[0]}.`
    : `Both positions are ${age(now - mine.posAt)} old. The sky takes ${plane.from}, which comes first in the settings.`;
}
