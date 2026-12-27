import type { Phase } from '../engine/heavens';

// The 20 minutes along the top of the Sky timeline: where things are on it, which marks share one
// circle, and which one a finger is on. All in points from its left edge; ui/Strip.tsx draws it.
export const SPAN_MS = 20 * 60000, STEP_MS = 5 * 60000;
export const LANE = 40, MARK_Y = 78, RING = 20, BASE_Y = 137, HIGH = 148; // the light's own lane, the planes below it, the ground
const TOUCH = 44, GLYPH = 11; // the least between two marks; half the sun's symbol

export const marginOf = (width: number) => (width < 360 ? 30 : 38);
export function xOf(at: number, start: number, width: number): number {
  const m = marginOf(width);
  return m + Math.min(1, Math.max(0, (at - start) / SPAN_MS)) * (width - 2 * m);
}
// Which of the five ticks have room for their words.
export const ticksOf = (width: number, scale: number) => (scale >= 1.6 ? [0, 4] : scale >= 1.3 || width < 360 ? [0, 2, 4] : [0, 1, 2, 3, 4]);

// Further off than this, a time is only good to the minute.
export const SURE_MS = 5 * 60000;
export function roughly(at: number, now: number): { at: number; rough: boolean; minutes: number } {
  const minutes = Math.round((at - now) / 60000), rough = at - now > SURE_MS;
  return { at: rough ? now + minutes * 60000 : at, rough, minutes };
}

export type Mark = { id: string; at: number; live?: boolean; rough?: boolean };
export type Group = { key: string; ids: string[]; x: number; rough: boolean };
// Marks too close for a finger become one, at the middle of them, or at Now when one of them is there.
export function groupsOf(marks: Mark[], start: number, width: number): Group[] {
  type G = Group & { xs: number[]; live: boolean };
  let all: G[] = [...marks].sort((a, b) => a.at - b.at).map((m) => { const x = m.live ? marginOf(width) : xOf(m.at, start, width); return { key: m.id, ids: [m.id], x, xs: [x], rough: !!m.rough, live: !!m.live }; });
  for (let i = 1; i < all.length;) {
    const a = all[i - 1], b = all[i];
    if (b.x - a.x >= TOUCH) { i++; continue; }
    const xs = [...a.xs, ...b.xs], live = a.live || b.live;
    all.splice(i - 1, 2, { key: a.key, ids: [...a.ids, ...b.ids], xs, live, rough: a.rough || b.rough, x: live ? marginOf(width) : xs.reduce((s, x) => s + x, 0) / xs.length });
    i = Math.max(1, i - 1); // it has moved, perhaps towards the one before
  }
  return all.map(({ key, ids, x, rough }) => ({ key, ids, x, rough }));
}
// The group nearest to a finger, or with `within` only one it is on. -1: none.
export function nearest(xs: number[], x: number, within = Infinity): number {
  'worklet';
  let best = -1, least = within;
  for (let i = 0; i < xs.length; i++) { const d = Math.abs(xs[i] - x); if (d <= least) { least = d; best = i; } }
  return best;
}

// The sunset in the lane above the planes: its symbol exactly where it happens, its words beside it
// where they fit. null: not in these 20 minutes.
export function sunsetAt(sunset: number | null, start: number, width: number, scale: number): { x: number; words: 'left' | 'right' | null } | null {
  if (sunset == null || sunset < start || sunset > start + SPAN_MS) return null;
  const x = xOf(sunset, start, width), room = GLYPH + 8 + 92 * scale;
  return { x, words: 18 * scale > LANE - 8 ? null : x + room <= width - 12 ? 'right' : x - room >= 12 ? 'left' : null };
}
export const dayLight = (sunAlt: number, phase: Phase, morning: boolean) => (sunAlt > -0.833 ? 'Daylight' : phase === 'night' ? 'Night' : morning ? 'Before sunrise' : 'After sunset');

// The 20 minutes of history that end at `end`. from, to: the part of that day there is, so far.
export type Span = { start: number; end: number; from: number; to: number };
export const spanOf = (want: number, day: { from: number; to: number }): Span => { const end = Math.min(day.to, want); return { start: end - SPAN_MS, end, ...day }; };
export const AFTER_MS = 5 * 60000; // an older one that was chosen has this much after it

// Top, at MID, at the ground. The lane is dark enough for white words at any hour.
export const MID = 0.64;
export const LIGHTS: Record<Phase, [string, string, string]> = {
  day: ['#1b436b', '#498ac0', '#b6cfd5'], golden: ['#33304f', '#8a6070', '#efaf7c'], dusk: ['#1c274a', '#5d5a88', '#c98a86'], night: ['#0b1329', '#273451', '#4c4a69'],
};
