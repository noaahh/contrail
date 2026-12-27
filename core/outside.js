// Outside mode, the parts that are plain data: which plane to show, which way it moves across the
// sky and when to look. Outside.jsx draws them.
import { wrap180 } from './view.js';
import { direction, height } from './words.js';

const RAD = Math.PI / 180;

// A pass row (store.passes) and/or the selected snapshot (store.selected) of one plane, as one
// target: { hex, name, from, nowElev, t, elevation, bearing, approx, turning, leaving, pinned, ... }.
// The row wins where both have a field: its t keeps counting past the closest approach.
function shape(row, sel, pinned) {
  const s = sel && {
    ...sel, from: sel.now.bearing, nowElev: sel.now.elevation, t: sel.closest?.t ?? null,
    elevation: sel.closest?.elevation ?? null, bearing: sel.closest?.bearing ?? null, approx: (sel.closest?.t ?? 0) > 300,
  };
  const t = { ...s, ...row, pinned };
  t.leaving = (row ? row.t < 0 : sel.approaching === false) || (t.window != null && t.window.end <= 0);
  return t;
}

// state: { pin: hex of the plane opened on purpose, or null; skipped: hexes passed over }.
// The pinned plane stays the target wherever it is in the passes, and after its pass, until it is
// skipped. When there is no news of it at all (gone quiet, out of range) it is `lost`, and comes
// back by itself if it shows up again. Without a pin: the first pass not skipped.
// Returns { target, then, lost }.
export function pickTarget({ pin = null, skipped = [] }, passes, selected) {
  const rows = passes.filter((p) => !skipped.includes(p.hex));
  let target = null;
  if (pin) {
    const row = passes.find((p) => p.hex === pin), sel = selected?.hex === pin && selected.now ? selected : null;
    if (!row && !sel) return { target: null, then: rows[0] ?? null, lost: true };
    target = shape(row, sel, true);
  } else if (rows[0]) target = shape(rows[0], null, false);
  return { target, then: rows.find((p) => p.hex !== target?.hex) ?? null, lost: false };
}

// Which way it moves across your sky while you face it: 'left', 'right', 'towards' or 'away', or
// null when that is not reliable: turning, nearly overhead (left and right lose their meaning), or
// no way to tell. From the track when known, else from where it is now to where it passes closest.
export function motion(t) {
  if (t.turning || t.nowElev == null || t.nowElev > 75) return null;
  let across, along;
  if (t.track != null) {
    across = Math.sin((t.track - t.from) * RAD);
    along = -Math.cos((t.track - t.from) * RAD);
  } else if (t.bearing != null && t.t != null && Math.abs(t.t) >= 20) {
    const d = wrap180(t.bearing - t.from) * Math.sign(t.t);
    if (Math.abs(d) < 3) return t.t > 0 ? 'towards' : 'away';
    return d > 0 ? 'right' : 'left';
  } else return null;
  if (Math.abs(across) < 0.26) return along > 0 ? 'towards' : 'away'; // within 15° of straight at you or away
  return across > 0 ? 'right' : 'left';
}
// Where to look for a pass that has not come into sight yet: "In 3:41, look south west, about
// halfway up the sky." Null once it is in sight: then where it is counts. High up there is no telling a direction.
export function openingCue(w) {
  if (!(w?.start > 0)) return null;
  const when = clock(w.start, w.start > 300), look = w.startElevation >= 70 ? '' : `${direction(w.startBearing)}, `;
  return `${when === 'now' ? 'Now' : `In ${when}`}, look ${look}${height(w.startElevation)}.`;
}
export const MOTION = { left: 'moving to your left', right: 'moving to your right', towards: 'coming towards you', away: 'flying away from you' };

// Seconds as a clock for someone looking up: "now" in the last few seconds, "1:38", or about so
// many minutes when far off or only roughly known.
export function clock(s, approx = false) {
  if (s < 5) return 'now';
  if (approx) return s < 90 ? 'about a minute' : `about ${Math.round(s / 60)} min`;
  if (s >= 600) return `about ${Math.round(s / 60)} min`;
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

// When to look, as { label, value, note }: value is null when there is no time to give. With
// target.window ({ start, end, best }, seconds from now: when it comes into sight, leaves it and is
// best seen) that window; else the closest approach (t). Turning or far off: approximate, said so.
export function timing(t) {
  const approx = !!(t.approx || t.turning);
  const note = t.turning ? 'It is turning, so the time may shift.' : approx ? 'Still far out, so the time is rough.' : null;
  const at = (label, s) => {
    const v = clock(s, approx);
    return { label: v === 'now' ? label : `${label} in`, value: v, note };
  };
  const w = t.window;
  if (w) {
    if (w.end <= 0) return { label: 'Out of sight now', value: null, note: null };
    if (w.start > 0) return at('In sight', w.start);
    if (w.best != null && w.best > -5) return at('Best view', Math.max(0, w.best));
    return at('Out of sight', w.end);
  }
  if (t.leaving) return { label: 'Past its closest, moving away', value: null, note: null };
  if (t.t == null) return null;
  return at('Closest to you', Math.max(0, t.t));
}
