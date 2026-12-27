// What a config `blocked` sector looks like: a calm silhouette of the near field, a tree line with
// a few soft roofs in front of it, made up from the sector's own numbers so it is the same on
// every visit and claims nothing about the real houses or trees there. Pure: angles in degrees.
// The scene projects and fills it (sky-draw.js drawBlocked). blocked: [fromDeg, toDeg, belowDeg].

// mulberry32, seeded from the sector, so the same sector always grows the same trees
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (from, to, below) => Math.round(from * 1000) * 73856093 ^ Math.round(to * 1000) * 19349663 ^ Math.round(below * 1000) * 83492791;

export const STEP = 0.4;     // deg between points of the tree line
export const SHOULDER = 4; // deg over which the tree line rounds down at each end of the sector
const smooth = (t) => t * t * (3 - 2 * t);

// { trees: [[az, el], ...] the top of the tree line from `from` to `to` (az may run past 360),
//   roofs: [[[az, el], ...], ...] one outline per house, from its foot on the horizon around its
//   roof and back down }. Trees stay between 0.7 and 1.08 of `below`, roofs under 0.8 of it.
export function nearField(from, to, below) {
  const end = to >= from ? to : to + 360, span = end - from, random = rng(seedOf(from, to, below));
  // Crowns: small overlapping round tops, 0.5 to 1.6° in radius, in groups of one height
  // (0.76 to 1.0 of `below`, a hedge or a row of trees), now and then one tall rounder tree.
  const crowns = [];
  for (let c = from + 0.6, group = 0; c < end; c += 0.5 + random() * 1.3) {
    if (group <= 0) group = below * (0.76 + random() * 0.24);
    const tall = random() < 0.12;
    crowns.push(tall ? { c, r: 1.5 + random() * 0.8, top: below * (1 + random() * 0.08) } : { c, r: 0.5 + random() * 1.1, top: group * (0.96 + random() * 0.06) });
    if (random() < 0.15) group = 0;
  }
  const trees = [];
  for (let i = 0, n = Math.max(2, Math.ceil(span / STEP)); i <= n; i++) {
    const az = from + (span * i) / n;
    let el = below * 0.7; // where the crowns meet
    for (const { c, r, top } of crowns) {
      const d = az - c;
      if (Math.abs(d) < r) el = Math.max(el, Math.min(below * 1.08, top - r * 0.9 * (1 - Math.sqrt(1 - (d / r) ** 2))));
    }
    const edge = Math.min(az - from, end - az);
    trees.push([az, el * Math.sqrt(smooth(Math.min(1, edge / SHOULDER)))]);
  }
  // Roofs: low, wide houses (8 to 17° across, about twice as wide as tall) with gaps between,
  // kept clear of the rounded ends. A hipped roof (a ridge along the house) or a gable end.
  const roofs = [];
  for (let a = from + SHOULDER + 0.5 + random() * 4; ; a += 2 + random() * 6) {
    const w = 8 + random() * 9, b = a + w;
    if (b > end - SHOULDER - 0.5) break;
    const eave = below * (0.3 + random() * 0.15), ridge = Math.min(below * 0.8, eave + below * (0.18 + random() * 0.17));
    const hip = random() < 0.6 ? w * (0.2 + random() * 0.15) : w / 2;
    roofs.push([[a, -1], [a, eave], [a + hip, ridge], [b - hip, ridge], [b, eave], [b, -1]]);
    a = b;
  }
  return { trees, roofs };
}
