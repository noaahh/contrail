// Tonight: one timeline of what is coming over you (the scene's passes) and what already passed
// (the server's history), as rows of plain words.
import { aircraftName, countdown, direction, height, km, passWhere } from './words.js';
import { isRare } from './collection.js';

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// passes: store.passes; history: /api/history passes (newest first); seen: Set of spotted hexes;
// stats: /api/stats or null.
export function timeline({ passes = [], history = [], seen = new Set(), stats = null }) {
  const coming = passes.map((p) => ({
    hex: p.hex,
    who: p.dest ? `${p.name} to ${p.dest}` : p.name,
    where: passWhere(p),
    when: countdown(p.t, p.approx),
    rare: isRare(p.type, stats),
    sunlit: !!p.sunlit,
  }));
  const firstSeen = new Map((stats?.newTypes ?? []).map((t) => [t.type, t.first]));
  const passed = history.map((h) => {
    const name = aircraftName({ callsign: h.callsign, airline: h.airline, type: h.type, model: h.model, registration: h.registration });
    const from = h.originCity ?? h.origin, to = h.destinationCity ?? h.destination;
    const route = from && to ? `${from} to ${to}` : null;
    const note = seen.has(h.hex) ? 'spotted' : firstSeen.get(h.type) === h.at ? 'first time seen' : isRare(h.type, stats) ? 'rare here' : null;
    const where = h.dist < 1500 ? `Overhead, ${Math.round(h.maxElev)}° up` : `${km(h.dist)} ${direction(h.bearing)}, ${height(h.maxElev, true)}`;
    return {
      key: `${h.hex} ${h.at}`, hex: h.hex,
      who: name, where: [route, where, note].filter(Boolean).join(' · '),
      when: hhmm(h.at), note,
    };
  });
  return { coming, passed };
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
