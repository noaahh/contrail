// How the sky is divided up for counting what an antenna hears, shared by the server that counts
// (server/station.js) and the page that shows it. One count is one plane at one look, LOOK_MS apart:
// a plane that crosses slowly counts more often than one that is gone in a minute.
//   heard  your antenna had a message from it in the last while, and somebody knew where it was
//   known  another source had it there, whether or not your antenna did
//   both   known, and heard as well
// both / known says how well you hear. Heard alone does not: an empty cell may just have no planes.
import { azOf, elOf } from './projection.js';
import { refractionLift } from './horizon.js';

export const LOOK_MS = 15000;
export const AZ_CELL = 5; // deg
// Fine near the horizon, where nearly all planes are and where hills matter.
export const EL_EDGES = [-2, 0, 1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 45, 60, 90];
export const RANGES = [ // m
  { to: 25000, name: 'Under 25 km' }, { to: 50000, name: '25 to 50 km' }, { to: 100000, name: '50 to 100 km' },
  { to: 200000, name: '100 to 200 km' }, { to: Infinity, name: 'Over 200 km' },
];
export const SECTOR = 30;                              // deg, for level against distance
export const DIST_CELL = 10000, DIST_MAX = 400000;     // m
export const LEVEL_CELL = 2, LEVEL_MIN = -40;          // dBFS, up to 0
export const FEW = 8; // fewer known planes in a cell than this say nothing about the antenna

// What the pages let you choose: how far back in days (0: all there is), and what to look at.
export const DAYS = [{ key: 1, name: 'Today' }, { key: 7, name: '7 days' }, { key: 30, name: '30 days' }, { key: 0, name: 'All' }];
export const MEASURES = [{ key: 'share', name: 'Share heard' }, { key: 'heard', name: 'Times heard' }];

const turn = (az) => ((az % 360) + 360) % 360;
// The cell of a direction and distance: { az, el, range }, indices. Below the lowest edge is the lowest row.
export function cellOf({ az, el, dist }) {
  let e = 0;
  while (e < EL_EDGES.length - 2 && el >= EL_EDGES[e + 1]) e++;
  return { az: Math.floor(turn(az) / AZ_CELL), el: e, range: RANGES.findIndex((r) => dist < r.to) };
}
// null: beyond what a receiver can hear, so a bad position.
export function levelCell({ az, dist }, level) {
  if (!Number.isFinite(level) || dist >= DIST_MAX) return null;
  return { sector: Math.floor(turn(az) / SECTOR), dist: Math.floor(dist / DIST_CELL), level: Math.floor(Math.min(-0.01, Math.max(LEVEL_MIN, level)) / LEVEL_CELL) };
}

// Where a plane stands in the sky from the eye: frame from createFrame() at the eye, f with lat, lon and
// alt (ellipsoidal m). dist is over the ground, slant is straight to it, both in m.
export function sightOf(frame, f) {
  const v = frame.toEnu(f.lat, f.lon, f.alt), dist = Math.hypot(v[0], v[1]);
  return { az: azOf(v[0], v[1]), el: elOf(...v) + refractionLift(dist), dist, slant: Math.hypot(...v) };
}

// A height in the sky as a share (0 bottom, 1 top) of the plot, where every row of cells is equally high.
const ROWS = EL_EDGES.length - 1;
export function elShare(el) {
  const v = Math.min(90, Math.max(EL_EDGES[0], el));
  let i = 0;
  while (i < ROWS - 1 && v >= EL_EDGES[i + 1]) i++;
  return (i + (v - EL_EDGES[i]) / (EL_EDGES[i + 1] - EL_EDGES[i])) / ROWS;
}

// Counts summed over distance: rows [az, el, range, heard, known, both] -> Map "az|el" -> { az, el, heard, known, both }.
// range: one of RANGES by index, null for all.
export function sumCells(rows, range = null) {
  const out = new Map();
  for (const [az, el, r, heard, known, both] of rows) {
    if (range != null && r !== range) continue;
    const key = `${az}|${el}`, c = out.get(key);
    if (c) { c.heard += heard; c.known += known; c.both += both; } else out.set(key, { az, el, heard, known, both });
  }
  return out;
}
// How much of what flew there was heard: 0 to 1, null when too few planes were known there to say.
export const shareOf = (c) => (c && c.known >= FEW ? c.both / c.known : null);

// Level against distance: rows [sector, dist, level, n] -> columns by distance with the counts per level
// and the median. sector: by index, null for all round.
export function levelColumns(rows, sector = null) {
  const cols = new Map();
  for (const [s, dist, level, n] of rows) {
    if (sector != null && s !== sector) continue;
    const c = cols.get(dist) ?? { dist, n: 0, levels: new Map() };
    c.n += n; c.levels.set(level, (c.levels.get(level) ?? 0) + n);
    cols.set(dist, c);
  }
  for (const c of cols.values()) {
    let left = c.n / 2;
    for (const [level, n] of [...c.levels].sort((a, b) => a[0] - b[0])) { left -= n; if (left <= 0) { c.median = (level + 0.5) * LEVEL_CELL; break; } }
  }
  return [...cols.values()].sort((a, b) => a.dist - b.dist);
}
