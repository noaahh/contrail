// The recorded passes as something to dig through: grouped, counted over time, filtered and taken away.
// A pass is a row of GET /api/history.
import { sector, compass, POINTS } from './words.js';
import { airlineName, typeNames } from './names.js';
import { DAY_MS, hhmm, midnight } from './time.js';

export const ARCHIVE_MAX = 20000; // the most passes looked at in one go
const HOUR = 3600000;
export const REACH = [{ key: 1, name: 'Today' }, { key: 7, name: '7 days' }, { key: 30, name: '30 days' }, { key: 0, name: 'All' }];
export const reachStart = (days, now) => (days ? midnight(now, days - 1) : 0);

const UP = [[15, 'Under 15° up'], [30, '15° to 30° up'], [45, '30° to 45° up'], [60, '45° to 60° up'], [Infinity, 'Over 60° up']];
const two = (n) => String(n).padStart(2, '0');
// What passes can be counted by. of(p): the group, null when the record does not say. order: the groups
// in their own order, for those that have one; the others go by size.
export const GROUPINGS = [
  { key: 'type', name: 'Aircraft', of: (p) => typeNames(p.type, p.model)?.short ?? null },
  { key: 'airline', name: 'Airline', of: (p) => airlineName(p.callsign, p.airline) },
  { key: 'route', name: 'Route', of: (p) => (p.origin && p.destination ? `${p.origin} to ${p.destination}` : null) },
  { key: 'side', name: 'Direction', of: (p) => compass(p.bearing), order: POINTS },
  { key: 'up', name: 'Height', of: (p) => UP.find(([to]) => p.maxElev < to)[1], order: UP.map((u) => u[1]) },
  { key: 'hour', name: 'Hour', of: (p) => `${two(new Date(p.at).getHours())}:00`, order: Array.from({ length: 24 }, (_, h) => `${two(h)}:00`) },
];
export const UNKNOWN = 'Not known';
const groupIn = (key, p) => GROUPINGS.find((g) => g.key === key).of(p) ?? UNKNOWN;

// only: { [grouping key]: group }; span: { from, to } or null. except: leave one of them out, to count
// what else there would be to choose.
export const pick = (passes, { only = {}, span = null, words = '' }, except = null) => {
  const w = words.trim().toLowerCase(), wants = Object.entries(only).filter(([k]) => k !== except);
  return passes.filter((p) => (except === 'span' || !span || (p.at >= span.from && p.at < span.to)) && wants.every(([k, v]) => groupIn(k, p) === v)
    && (!w || [p.callsign, p.registration, p.hex, p.type, p.model].some((v) => v?.toLowerCase().includes(w))));
};
// [{ group, n }]: in the grouping's own order with its empty ones, else the largest first. Unknown last.
export function countBy(passes, key) {
  const g = GROUPINGS.find((x) => x.key === key), n = new Map((g.order ?? []).map((k) => [k, 0]));
  for (const p of passes) { const k = groupIn(key, p); n.set(k, (n.get(k) ?? 0) + 1); }
  const rows = [...n].map(([group, count]) => ({ group, n: count }));
  if (!g.order) rows.sort((a, b) => b.n - a.n || (a.group < b.group ? -1 : 1));
  return [...rows.filter((r) => r.group !== UNKNOWN), ...rows.filter((r) => r.group === UNKNOWN)];
}

// Passes over time: by hour up to a week, by day beyond. [{ from, to, n }], every step there is, by the
// calendar, so a day with a clock change is still one day.
export function overTime(passes, from, to) {
  const daily = to - from > 7.5 * DAY_MS, out = [];
  const next = daily ? (t) => midnight(t, -1) : (t) => t + HOUR;
  for (let t = daily ? midnight(from) : Math.floor(from / HOUR) * HOUR; t < to; t = next(t)) out.push({ from: t, to: next(t), n: 0 });
  const sorted = passes.map((p) => p.at).sort((a, b) => a - b);
  let i = 0;
  for (const at of sorted) { while (i < out.length && at >= out[i].to) i++; if (i < out.length && at >= out[i].from) out[i].n++; }
  return out;
}

const ORDER = {
  at: (p) => p.at, callsign: (p) => p.callsign ?? p.registration, type: (p) => typeNames(p.type, p.model)?.short, route: (p) => groupIn('route', p),
  dist: (p) => p.dist, up: (p) => p.maxElev, alt: (p) => p.alt, side: (p) => sector(p.bearing),
};
export function sortPasses(passes, { key, down }) {
  const of = ORDER[key];
  return [...passes].sort((a, b) => {
    const x = of(a) ?? null, y = of(b) ?? null;
    if (x == null || y == null) return (x == null) - (y == null);
    const d = typeof x === 'string' ? x.localeCompare(y) : x - y;
    return (down ? -d : d) || b.at - a.at;
  });
}

const CSV = [
  ['time', (p) => new Date(p.at).toISOString()], ['hex', (p) => p.hex], ['callsign', (p) => p.callsign], ['registration', (p) => p.registration], ['type', (p) => p.type],
  ['model', (p) => p.model], ['airline', (p) => p.airline], ['origin', (p) => p.origin], ['destination', (p) => p.destination], ['distance_m', (p) => Math.round(p.dist)],
  ['elevation_deg', (p) => p.elev.toFixed(1)], ['highest_deg', (p) => p.maxElev.toFixed(1)], ['bearing_deg', (p) => Math.round(p.bearing)], ['altitude_m', (p) => Math.round(p.alt)],
  ['source', (p) => p.src], ['own_receiver', (p) => (p.own ? 1 : 0)],
];
// Text from the radio could start with a sign a spreadsheet takes for a formula: it is kept as text.
const field = (v) => { const s = v == null ? '' : typeof v === 'string' && /^[=+\-@]/.test(v) && !Number.isFinite(+v) ? `'${v}` : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
export const toCsv = (passes) => [CSV.map(([k]) => k), ...passes.map((p) => CSV.map(([, of]) => field(of(p))))].map((r) => r.join(',')).join('\r\n') + '\r\n';

// "14:00 to 16:00", with the day when it is not all on one.
export function spanWords({ from, to }, day) {
  const a = day(from), b = day(to - 1), whole = midnight(from) === from && midnight(to) === to;
  return whole ? (a === b ? a : `${a} to ${b}`) : a === b ? `${a}, ${hhmm(from)} to ${hhmm(to)}` : `${a} ${hhmm(from)} to ${b} ${hhmm(to)}`;
}
