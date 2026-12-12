// The collection: what you have spotted (the logbook, /api/seen), set against what passes over
// you (the server's pass history, /api/stats). All plain data in, plain data out.
import { airlineName, typeNames } from './names.js';

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }; // as server/store.js
const familyOf = (type, model) => typeNames(type, model)?.family ?? null;

// Rare here: the history is long enough to tell (MIN_PASSES), and this type passed over at most
// twice, or never. Unknown types are not called rare.
const MIN_PASSES = 50;
export function isRare(type, stats) {
  if (!type || !stats?.types || (stats.totals?.passes ?? 0) < MIN_PASSES) return false;
  return (stats.types.find((t) => t.type === type)?.n ?? 0) <= 2;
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

// log: logbook entries { hex, at, callsign, type, aircraft, airline }, newest first.
// stats: /api/stats (or null while loading). now: epoch ms.
export function collection(log, stats, now = Date.now()) {
  const families = new Map(); // family -> { family, n, first, last }
  const airlines = new Set();
  for (const e of log) {
    const a = airlineName(e.callsign, e.airline);
    if (a) airlines.add(a);
    const f = familyOf(e.type, e.aircraft);
    if (!f) continue;
    const x = families.get(f) ?? { family: f, n: 0, first: e.at, types: new Set() };
    x.n++;
    x.first = Math.min(x.first, e.at);
    x.types.add(e.type);
    families.set(f, x);
  }
  const days = stats?.totals?.since ? (now - stats.totals.since) / DAY : 0;
  const overhead = new Map(); // family -> passes over home
  for (const t of stats?.types ?? []) {
    const f = familyOf(t.type, t.model);
    if (f) overhead.set(f, (overhead.get(f) ?? 0) + t.n);
  }
  const rareFamily = (x) => [...x.types].some((t) => isRare(t, stats));
  const types = [...families.values()]
    .sort((a, b) => b.n - a.n || a.family.localeCompare(b.family))
    .map((x) => ({ family: x.family, n: x.n, first: x.first, rare: rareFamily(x) }));
  return {
    counts: { planes: log.length, types: families.size, airlines: airlines.size },
    types,
    // The latest firsts: when a type joined the collection.
    firsts: [...types].sort((a, b) => b.first - a.first).slice(0, 3),
    rare: types.filter((t) => t.rare),
    // Types that pass over you but are not in the collection yet, the most frequent first.
    toCatch: [...overhead].filter(([f]) => !families.has(f))
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([family, n]) => ({ family, n, note: `passes ${often(n, days)}` })),
    days,
  };
}

// "Your sky this week" line: passes over the last 7 days, the busiest hour, the rarest visitor.
export function weekLine(stats, now = Date.now()) {
  if (!stats?.totals?.passes) return null;
  const since = dayOf(now - 6 * DAY);
  const week = (stats.perDay ?? []).filter((d) => d.day >= since).reduce((s, d) => s + d.n, 0);
  const busiest = [...(stats.busiestHours ?? [])].sort((a, b) => b.n - a.n)[0];
  const rare = (stats.rarestTypes ?? []).find((t) => t.n <= 2 && now - t.last < 7 * DAY && stats.totals.passes >= MIN_PASSES);
  const parts = [`${week} plane${week === 1 ? '' : 's'} passed over you this week`];
  if (busiest) parts[0] += `, busiest around ${String(busiest.hour).padStart(2, '0')}:00`;
  const line = `${parts[0]}.`;
  return rare ? `${line} The rarest visitor was ${article(familyOf(rare.type, rare.model) ?? rare.type)}.` : line;
}

const article = (name) => `${/^[AEIOU]/i.test(name) && !/^U[A-Z]/.test(name) ? 'an' : 'a'} ${name}`;
