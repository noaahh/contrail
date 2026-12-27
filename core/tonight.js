// Tonight: one timeline of what is coming over you (the scene's passes) and what already passed
// (the server's history), as rows of plain words. The archive helpers below page through that
// history a day at a time and tell each recorded pass back, from what the server kept.
import { aircraftName, countdown, direction, height, km, norm, passWhere, lookFor } from './words.js';
import { compatibleFlight } from './sightings.js';
import { isRare } from './collection.js';

const HOUR = 3600000, DAY = 24 * HOUR, FT = 0.3048;
export const RECENT_MS = 12 * HOUR; // today's page reaches back at least this far, across midnight
export const SIGHT_MS = 10 * 60000; // a logbook entry this close to a pass is a sighting of that pass

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const number = new Intl.NumberFormat('en');
const midnight = (ms, back = 0) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - back); return d.getTime(); };
const daysAgo = (ms, now) => Math.round((midnight(now) - midnight(ms)) / DAY); // DST days are 23 or 25 hours

// "Today", "Yesterday", "Tuesday 8 December".
export function dayName(ms, now) {
  const n = daysAgo(ms, now);
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : new Date(ms).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

// The stretch of history one page shows, for readHistory(limit, start, end) with end exclusive.
// back 0 is today, reaching back at least RECENT_MS so last night stays in view after midnight,
// and open ended. back n is that whole day.
export function daySlice(back, now) {
  return back
    ? { back, start: midnight(now, back), end: midnight(now, back - 1) }
    : { back, start: Math.min(midnight(now), now - RECENT_MS), end: Infinity };
}

// How many days back the archive goes: to the first recorded pass, at most maxDays.
export const furthestBack = (since, now, maxDays = 30) => (since ? Math.min(maxDays, daysAgo(since, now)) : 0);

// Passes per hour across a slice, oldest hour first: [{ start, n }]. passes: history rows.
export function hourStrip(passes, slice, now) {
  const first = new Date(slice.start); first.setMinutes(0, 0, 0);
  const end = Math.min(slice.end, now), out = [];
  for (let t = first.getTime(); t < end; t += HOUR) out.push({ start: t, n: passes.filter((p) => p.at >= t && p.at < t + HOUR).length });
  return out;
}

// Match each timestamped sighting to just the nearest compatible visit in this archive.
function matchSightings(history, log) {
  const visits = new Map(), matches = new Map();
  for (const h of history) {
    const hex = h.hex.toLowerCase();
    if (!visits.has(hex)) visits.set(hex, []);
    visits.get(hex).push(h);
  }
  for (const e of log) {
    if (!Number.isFinite(e.at)) continue;
    let best, distance = Infinity;
    for (const h of visits.get(e.hex.toLowerCase()) ?? []) {
      if (!compatibleFlight(h, e) || e.at < (h.firstAt ?? h.at) - SIGHT_MS || e.at > (h.lastAt ?? h.at) + SIGHT_MS) continue;
      const d = Math.abs(e.at - h.at);
      if (d < distance) { best = h; distance = d; }
    }
    if (best && !matches.has(best)) matches.set(best, e);
  }
  return matches;
}
export const sightingOf = (h, log = []) => matchSightings([h], log).get(h) ?? null;

// Where a closest point sits on the sky map: the zenith in the centre, the horizon at radius r,
// north up and east to the right, as on the radar disc.
export function skyXY(bearing, elev, r = 1) {
  const d = (r * (90 - Math.max(0, Math.min(90, elev)))) / 90, b = (norm(bearing) * Math.PI) / 180;
  return { x: d * Math.sin(b), y: -d * Math.cos(b) };
}

// The direction most of these passes came closest from, or null with none.
export function mostlyFrom(passes) {
  const n = new Map();
  for (const p of passes) n.set(direction(p.bearing), (n.get(direction(p.bearing)) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// passes: store.passes; history: /api/history passes (newest first); log: logbook entries
// ({ hex, at }), to tell sightings from records. stats: /api/stats or null.
export function timeline({ passes = [], history = [], log = [], stats = null }) {
  const coming = passes.map(lookFor).map((p) => ({
    hex: p.hex,
    who: p.dest ? `${p.name} to ${p.dest}` : p.name,
    where: passWhere(p),
    when: countdown(p.t, p.approx),
    rare: isRare(p.type, stats),
    sunlit: !!p.sunlit,
  }));
  const firstSeen = new Map((stats?.newTypes ?? []).map((t) => [t.type, t.first]));
  const sightings = matchSightings(history, log);
  const passed = history.map((h) => {
    const name = aircraftName({ callsign: h.callsign, airline: h.airline, type: h.type, model: h.model, registration: h.registration });
    const from = h.originCity ?? h.origin, to = h.destinationCity ?? h.destination;
    const route = from && to ? `${from} to ${to}` : null;
    const sighted = sightings.has(h);
    const note = sighted ? 'spotted' : firstSeen.get(h.type) === h.at ? 'first time seen' : isRare(h.type, stats) ? 'rare here' : null;
    const where = h.dist < 1500 ? `Overhead, ${Math.round(h.maxElev)}° up` : `${km(h.dist)} ${direction(h.bearing)}, ${height(h.maxElev, true)}`;
    return {
      key: `${h.hex} ${h.at}`, hex: h.hex, pass: h, sighted, sighting: sightings.get(h) ?? null,
      who: name, route, where: [route, where, note].filter(Boolean).join(' · '),
      when: hhmm(h.at), note,
    };
  });
  return { coming, passed };
}

// A recorded pass told back in sentences, from the row alone: nothing is replayed or guessed.
// h: a history row; log: logbook entries; now: epoch ms.
export function passStory(h, log = [], now = Date.now(), sighting = sightingOf(h, log)) {
  const before = !sighting && log.find((e) => e.hex === h.hex);
  const near = h.firstAt && h.lastAt && h.lastAt - h.firstAt >= 60000 ? ` It was near you from ${hhmm(h.firstAt)} to ${hhmm(h.lastAt)}.` : '';
  const up = h.alt != null ? `, flying at ${number.format(Math.round(h.alt / 100) * 100)} m (${number.format(Math.round(h.alt / FT / 100) * 100)} ft)` : '';
  const where = h.dist < 1000 ? `right above you, ${Math.round(h.elev)}° up` : `${km(h.dist)} to your ${direction(h.bearing)}, ${height(h.elev)}`;
  const highest = h.maxElev != null && Math.round(h.maxElev) > Math.round(h.elev) ? ` At its highest it stood ${Math.round(h.maxElev)}° up.` : '';
  return {
    when: `${dayName(h.at, now)} at ${hhmm(h.at)}`,
    closest: `Closest at ${hhmm(h.at)}, ${where}${up}.${highest}${near}`,
    heard: h.own ? 'Heard by your own receiver.' : 'Heard through a public feed.',
    sighted: !!sighting,
    seen: sighting
      ? sighting.at == null ? 'You spotted this aircraft.' : `You spotted it at ${hhmm(sighting.at)}.`
      : before ? 'You have spotted this aircraft before, but not on this pass.' : 'Recorded by the server. You did not mark it as spotted.',
    facts: [h.registration, h.callsign?.trim(), h.model ?? h.type].filter(Boolean),
  };
}

// The summary under the timeline: "34 planes passed over you today. Busiest hour so far: 19:00."
export function todayLine(stats, today) {
  const n = today ?? stats?.totals?.today;
  if (n == null) return null;
  if (!n) return 'Nothing has passed over you yet today.';
  const hours = stats?.busiestHours?.filter((h) => h.n > 0) ?? [];
  const busiest = hours.sort((a, b) => b.n - a.n)[0];
  const line = `${n} plane${n === 1 ? '' : 's'} passed over you today.`;
  return busiest ? `${line} Usually busiest around ${String(busiest.hour).padStart(2, '0')}:00.` : line;
}
