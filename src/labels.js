// Which aircraft get labels and lines. The selected aircraft and the next three passes are
// "strong": always labelled, with their trail. On desktop nearer planes get a short name label
// too, fading out between FADE_M and FAR_M from the camera; beyond FAR_M none is drawn at all
// (instead of drawn at zero alpha). Phones only annotate strong aircraft. Beyond DOT_M from the
// eye (home view) a plane is drawn as a dot rather than a silhouette.
export const FADE_M = 20000, FAR_M = 40000, DOT_M = 45000;
const HYSTERESIS = 1.1; // a label near FAR_M is invisible anyway; this stops it flickering in and out

export function strongSet(passes, ...hexes) {
  const strong = new Set();
  for (let i = 0; i < passes.length && i < 3; i++) strong.add(passes[i].hex);
  for (const hex of hexes) if (hex) strong.add(hex);
  return strong;
}

// Does a plane at `distance` m from the camera get a label? `had`: it has one now.
export function wantsLabel({ strong, phone, distance, had = false }) {
  if (strong) return true;
  if (phone) return false;
  return distance < (had ? FAR_M * HYSTERESIS : FAR_M);
}

export const wantsLines = ({ strong }) => strong;

// Dot or silhouette, with the same slack so a plane near DOT_M does not keep switching.
export const wantsDot = ({ distance, dot }) => distance > (dot ? DOT_M / HYSTERESIS : DOT_M);

// Where a label goes: under the plane, else above it, to its right or its left, trying first the
// side it had last time so labels do not hop between frames. It must stay inside `bounds` (the
// visible sky) and clear of `blockers` (the overlay's cards and buttons, labels already placed),
// with `pad` px to spare. null when no side is free: the label is left out.
// anchor: { x, y, r } the plane on screen and its radius; size: { w, h }; bounds: { x0, y0, x1, y1 }.
export const SIDES = ['below', 'above', 'right', 'left'];
const GAP = 6;
export function placeLabel(anchor, size, blockers, bounds, prefer = null, pad = 4) {
  const { x, y, r } = anchor, { w, h } = size;
  for (const side of prefer && SIDES.includes(prefer) ? [prefer, ...SIDES.filter((s) => s !== prefer)] : SIDES) {
    const bx = side === 'right' ? x + r + GAP : side === 'left' ? x - r - GAP - w : x - w / 2;
    const by = side === 'below' ? y + r + GAP : side === 'above' ? y - r - GAP - h : y - h / 2;
    if (bx < bounds.x0 || by < bounds.y0 || bx + w > bounds.x1 || by + h > bounds.y1) continue;
    if (blockers.some((b) => bx < b.x + b.w + pad && bx + w + pad > b.x && by < b.y + b.h + pad && by + h + pad > b.y)) continue;
    return { side, x: bx, y: by, w, h };
  }
  return null;
}
