// The collection: what you have spotted (the logbook, /api/sightings), set against what passes over
// you (the server's pass history, /api/stats), and the story of it: a journal of watching
// sessions and the places the planes flew between. All plain data in, plain data out.
import { airlineName, placeName, typeNames } from './names.js';
import { aircraftName } from './words.js';

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }; // as server/store.js

// What a type counts as: its family. A type core/names.js does not know has only its model's name,
// which is spelled in many ways: its code holds it together.
export const familyOf = (type, model) => typeNames(type)?.family ?? typeNames(null, model)?.family ?? null;
// The family in words. seen: the { type, model } it was met as; for a type only known by its model,
// the shortest way that was spelled.
export function familyName(family, seen) {
  if (seen.some(({ type }) => type && typeNames(type).family === family && typeNames(type).full !== type.trim())) return family;
  return seen.map((s) => s.model).filter(Boolean).sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? family;
}

// What passed over home, by family: family -> { n, seen }. Asked for every plane, so kept per answer.
const added = new WeakMap(); // stats.types -> that map
function overhead(stats) {
  const types = stats?.types;
  if (!types) return new Map();
  if (!added.has(types)) {
    const by = new Map();
    for (const { type, model, n } of types) {
      const f = familyOf(type, model);
      if (!f) continue;
      const x = by.get(f) ?? { n: 0, seen: [] };
      x.n += n; x.seen.push({ type, model });
      by.set(f, x);
    }
    added.set(types, by);
  }
  return added.get(types);
}

// Rare here: the history is long enough to tell (MIN_PASSES), and the whole family passed over at
// most twice, or never: an A321 is not rare where A320s pass all day. Unknown types are not called rare.
const MIN_PASSES = 50, RARE = 2;
export const isRareFamily = (family, stats) => !!family && !!stats?.types && (stats.totals?.passes ?? 0) >= MIN_PASSES && (overhead(stats).get(family)?.n ?? 0) <= RARE;
export const isRare = (type, stats) => !!type && isRareFamily(familyOf(type), stats);

// Families that pass over you and are not among `has` (a Set or Map by family), the most frequent
// first: { family, name, n, often }.
export function missing(stats, has, now, most) {
  const days = stats?.totals?.since ? (now - stats.totals.since) / DAY : 0;
  return [...overhead(stats)].filter(([f]) => !has.has(f))
    .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, most)
    .map(([family, { n, seen }]) => ({ family, name: familyName(family, seen), n, often: often(n, days) }));
}

// How often something passes, in words, from n passes over `days` of history.
export function often(n, days) {
  const perDay = n / Math.max(days, 1);
  if (perDay >= 3) return 'several times a day';
  if (perDay >= 1.5) return 'about twice a day';
  if (perDay >= 0.8) return 'most days';
  if (perDay >= 0.3) return 'a few times a week';
  if (perDay >= 0.1) return 'now and then';
  return 'rarely';
}

// log: logbook entries { hex, at, callsign, registration, type, aircraft, airline, leg }, newest
// first, one per sighting (the same aircraft can be in it more than once).
// stats: /api/stats (or null while loading). now: epoch ms.
export function collection(log, stats, now = Date.now()) {
  const families = new Map(); // family -> { hexes, first, seen }
  const airlines = new Set();
  for (const e of log) {
    const a = airlineName(e.callsign, e.airline);
    if (a) airlines.add(a);
    const f = familyOf(e.type, e.aircraft);
    if (!f) continue;
    const x = families.get(f) ?? { hexes: new Set(), first: e.at, seen: [] };
    x.hexes.add(e.hex);
    x.first = Math.min(x.first, e.at);
    x.seen.push({ type: e.type, model: e.aircraft });
    families.set(f, x);
  }
  const types = [...families]
    .map(([f, x]) => ({ family: familyName(f, x.seen), n: x.hexes.size, first: x.first, rare: isRareFamily(f, stats) }))
    .sort((a, b) => b.n - a.n || a.family.localeCompare(b.family));
  return {
    // planes: distinct aircraft, sightings: every time you spotted one.
    counts: { planes: new Set(log.map((e) => e.hex)).size, sightings: log.length, types: families.size, airlines: airlines.size },
    types,
    // The latest firsts: when a type joined the collection.
    firsts: [...types].sort((a, b) => b.first - a.first).slice(0, 3),
    rare: types.filter((t) => t.rare),
    // Types that pass over you but are not in the collection yet, the most frequent first.
    toCatch: missing(stats, families, now, 5).map((m) => ({ family: m.name, n: m.n, note: `passes ${m.often}` })),
  };
}

// "Your sky this week" line: passes over the last 7 days, the busiest hour, the rarest visitor.
export function weekLine(stats, now = Date.now()) {
  if (!stats?.totals?.passes) return null;
  const since = dayOf(now - 6 * DAY);
  const week = (stats.perDay ?? []).filter((d) => d.day >= since).reduce((s, d) => s + d.n, 0);
  const busiest = [...(stats.busiestHours ?? [])].sort((a, b) => b.n - a.n)[0];
  const rare = (stats.rarestTypes ?? []).find((t) => isRare(t.type, stats) && now - t.last < 7 * DAY);
  const parts = [`${week} plane${week === 1 ? '' : 's'} passed over you this week`];
  if (busiest) parts[0] += `, busiest around ${String(busiest.hour).padStart(2, '0')}:00`;
  const line = `${parts[0]}.`;
  return rare ? `${line} The rarest visitor was ${article(familyName(familyOf(rare.type), [rare]))}.` : line;
}

const article = (name) => `${/^[AEIOU]/i.test(name) && !/^U[A-Z]/.test(name) ? 'an' : 'a'} ${name}`;

// --- the journal and the places ---

const SESSION_GAP = 45 * 60000; // sightings further apart than this start a new watching session
const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat([], { weekday: 'long' });
const dayMonth = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short' });
const CODE = /^[A-Z0-9]{3,4}$/;

// 'ZRH → LHR' -> { from: 'ZRH', to: 'LHR' }. A side without a code is null, a leg with neither is null.
export function parseLeg(leg) {
  if (typeof leg !== 'string') return null;
  const [from, to] = leg.split(/→|->/).map((s) => s.trim().toUpperCase());
  const ok = (c) => (c && CODE.test(c) ? c : null);
  return ok(from) || ok(to) ? { from: ok(from), to: ok(to) } : null;
}

// Every airport code in the logbook's routes, sorted.
export const legCodes = (log) => [...new Set(log.flatMap((e) => { const l = parseLeg(e.leg); return l ? [l.from, l.to] : []; }).filter(Boolean))].sort();

// places: { [code]: { name, city, lat, lon } }, as /api/places answers. Usable with a position.
const placeOf = (code, places) => { const p = places?.[code]; return Number.isFinite(p?.lat) && Number.isFinite(p?.lon) ? p : null; };
export const placeLabel = (code, places) => places?.[code]?.city || placeName(places?.[code]?.name) || code;

const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const duration = (min) => (min < 90 ? `${min} minutes` : `${Math.round(min / 30) / 2} hours`);
function partOfDay(ms) {
  const h = new Date(ms).getHours();
  return h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
}

// The logbook as watching sessions, newest first, each with a recap sentence and its sightings in
// the order they happened. A sighting is marked when it brought a new type into the collection,
// or its type rarely passes here. stats and places may be missing: the words get plainer.
export function journal(log, { stats = null, places = {}, gap = SESSION_GAP } = {}) {
  const sorted = [...log].sort((a, b) => b.at - a.at);
  const firstOf = new Map(); // family -> its earliest sighting
  for (const e of sorted) { const f = familyOf(e.type, e.aircraft); if (f) firstOf.set(f, e); }
  const sessions = [];
  let cur = null;
  for (const e of sorted) {
    if (!cur || cur.start - e.at > gap) sessions.push(cur = { start: e.at, end: e.at, sightings: [] });
    cur.start = e.at;
    const f = familyOf(e.type, e.aircraft), l = parseLeg(e.leg), family = f && familyName(f, [{ type: e.type, model: e.aircraft }]);
    const from = l?.from && placeLabel(l.from, places), to = l?.to && placeLabel(l.to, places);
    cur.sightings.unshift({
      key: `${e.hex} ${e.at}`, id: e.id, place: e.place ?? null, placePending: !!e.placePending, hex: e.hex, at: e.at, when: hhmm(e.at), to: l?.to ?? null,
      who: aircraftName({ ...e, model: e.aircraft }),
      route: from && to ? `${from} to ${to}` : to ? `To ${to}` : from ? `From ${from}` : null,
      detail: [typeNames(e.type, e.aircraft)?.full, e.registration, e.callsign].filter(Boolean).join(' · '),
      first: f && firstOf.get(f) === e ? family : null,
      rare: isRareFamily(f, stats) ? family : null,
    });
  }
  return sessions.map((s) => ({
    key: String(s.start), start: s.start, end: s.end,
    title: `${weekday.format(s.start)} ${partOfDay(s.start)}`,
    when: `${dayMonth.format(s.start)}, ${hhmm(s.start)}${s.end - s.start >= 60000 ? ` to ${hhmm(s.end)}` : ''}`,
    recap: recap(s, places),
    sightings: s.sightings,
  }));
}

// "4 planes over 35 minutes. Your first Boeing 787. 3 were heading to London."
function recap(s, places) {
  const n = s.sightings.length, min = Math.round((s.end - s.start) / 60000);
  const out = [n === 1 ? `One plane, ${article(s.sightings[0].who)}.` : `${n} planes${min >= 2 ? ` over ${duration(min)}` : ''}.`];
  const firsts = [...new Set(s.sightings.map((x) => x.first).filter(Boolean))];
  if (firsts.length) out.push(`Your first ${list(firsts)}.`);
  const rare = [...new Set(s.sightings.map((x) => x.rare).filter((f) => f && !firsts.includes(f)))];
  if (rare.length) out.push(`A rare visitor here too, ${article(rare[0])}.`);
  const to = new Map();
  for (const x of s.sightings) if (x.to) to.set(x.to, (to.get(x.to) ?? 0) + 1);
  const [code, k] = [...to].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (k >= 2) out.push(`${k === n ? 'All' : k} were heading to ${placeLabel(code, places)}.`);
  return out.join(' ');
}

// The places the planes flew between: airports with how many planes were heading there and coming
// from there, the legs between two placed airports, the airports without a known position, and
// how many sightings had no route on file.
export function destinations(log, places = {}) {
  const airports = new Map(), legs = new Map();
  let noRoute = 0;
  const count = (code, k) => { const a = airports.get(code) ?? { code, to: 0, from: 0 }; a[k]++; airports.set(code, a); };
  for (const e of log) {
    const l = parseLeg(e.leg);
    if (!l) { noRoute++; continue; }
    if (l.to) count(l.to, 'to');
    if (l.from) count(l.from, 'from');
    if (l.from && l.to && l.from !== l.to) {
      const key = `${l.from} ${l.to}`;
      legs.set(key, { key, from: l.from, to: l.to, n: (legs.get(key)?.n ?? 0) + 1 });
    }
  }
  const all = [...airports.values()]
    .map((a) => ({ ...a, n: a.to + a.from, label: placeLabel(a.code, places), place: placeOf(a.code, places) }))
    .sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
  return {
    airports: all,
    placed: all.filter((a) => a.place),
    unknown: all.filter((a) => !a.place),
    legs: [...legs.values()].filter((l) => placeOf(l.from, places) && placeOf(l.to, places)).sort((a, b) => b.n - a.n),
    noRoute,
  };
}

// (lat, lon) -> [x, y] in a w by h box, fitting every point with pad to spare. Equirectangular,
// squeezed by the cosine of the middle latitude so Europe looks like Europe. At least MIN_SPAN
// degrees are shown, so a few nearby airports do not fill the box edge to edge.
// ponytail: no dateline handling, legs across the Pacific stretch over the whole width.
const MIN_SPAN = 6;
export function fit(points, w, h, pad = 24) {
  const lats = points.map((p) => p.lat), lons = points.map((p) => p.lon);
  const k = Math.cos(((Math.min(...lats) + Math.max(...lats)) / 2) * Math.PI / 180);
  const x0 = Math.min(...lons) * k, x1 = Math.max(...lons) * k, y0 = -Math.max(...lats), y1 = -Math.min(...lats);
  const scale = Math.min((w - 2 * pad) / Math.max(x1 - x0, MIN_SPAN), (h - 2 * pad) / Math.max(y1 - y0, MIN_SPAN));
  const ox = w / 2 - ((x0 + x1) / 2) * scale, oy = h / 2 - ((y0 + y1) / 2) * scale;
  return (lat, lon) => [ox + lon * k * scale, oy - lat * scale];
}
