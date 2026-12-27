import { isRare } from './collection.js';
import { typeNames } from './names.js';

// The one pass worth stepping out for, with the one reason why, or null when none stands out.
// Every reason is about you or this sky: rare over here, a type your log lacks, a plane you logged
// before, lit by the sun after sunset, almost overhead, in sight for minutes. Plain visibility
// alone is not a reason: most passes are fine to look at. Sooner beats later, so a pick does not
// send you out for an hour. The last pick (prev) is kept, with its reason, until another scores
// KEEP times as well, so the card does not flip between two planes every second.
// passes: store.passes; stats: /api/stats or null; log: logbook entries (useLog().log).
// Returns { hex, key, reason, score }.
const KEEP = 1.3;
const NEED_FAMILIES = 3; // a log this small would call everything new
const family = (type, model) => typeNames(type, model)?.family;

// Why a pass is worth it, as [key, weight, words]: none, one or several.
export function reasonsFor(stats, log) {
  const spotted = new Set(log.map((e) => e.hex));
  const families = new Set(log.map((e) => family(e.type, e.aircraft)).filter(Boolean));
  return (p) => {
    const w = p.window, elevation = w?.elevation ?? p.elevation, shown = w ? w.end - w.start : 0, f = family(p.type, p.aircraft);
    return [
      isRare(p.type, stats) && ['rare', 3, 'A rare visitor here'],
      f && families.size >= NEED_FAMILIES && !families.has(f) && ['new', 2, 'Not in your collection yet'],
      p.sunlit && ['sunlit', 1, 'Still in sunlight up there'],
      spotted.has(p.hex) && ['again', 0.5, 'You spotted this one before'],
      elevation >= 75 && ['overhead', 0.6, 'Almost straight overhead'],
      shown >= 180 && ['long', 0.4, `In sight for ${Math.round(shown / 60)} minutes`],
    ].filter(Boolean);
  };
}

export function recommend(passes, { stats = null, log = [], prev = null } = {}) {
  const why = reasonsFor(stats, log), scored = [];
  for (const p of passes) {
    const w = p.window, elevation = w?.elevation ?? p.elevation, shown = w ? w.end - w.start : 0, reasons = why(p);
    if (!reasons.length) continue;
    const view = (Math.min(elevation, 90) / 90) * 0.6 + Math.min(shown / 180, 1) * 0.4;
    const soon = 1 / (1 + Math.max(0, w?.start ?? p.t) / 900);
    const score = (view + reasons.reduce((s, r) => s + r[1], 0)) * soon * (p.approx ? 0.8 : 1);
    scored.push({ p, reasons, score });
  }
  if (!scored.length) return null;
  const top = scored.reduce((a, b) => (b.score > a.score ? b : a));
  const held = prev && scored.find((s) => s.p.hex === prev.hex);
  const pick = held && held.score * KEEP >= top.score ? held : top;
  const [key, , reason] = (pick === held && pick.reasons.find((r) => r[0] === prev.key)) || pick.reasons.reduce((a, b) => (b[1] > a[1] ? b : a));
  return { hex: pick.p.hex, key, reason, score: pick.score };
}

// The hexes of the rows under the next pass: the `count` after it, in order. A recommended pass
// further down takes the last row, so it stays in sight (with no rows at all, it is the one row).
export function rowsAfter(passes, count, recHex) {
  const after = passes.slice(1).map((p) => p.hex), shown = after.slice(0, count);
  if (!recHex || shown.includes(recHex) || !after.includes(recHex)) return shown;
  return [...shown.slice(0, Math.max(0, count - 1)), recHex];
}
