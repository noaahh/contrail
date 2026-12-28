// The ground in squares, counted a day at a time, for what is too much to draw one by one: how many flights
// went over each (server/tracks.js), and how much of the traffic over each your antenna hears
// (server/station.js). The page draws both as a heatmap.
// Squares are those of the map: at level L the world is 2^L of them wide. A Map from the square's key to its
// counts, a list whose length depends on what is counted.
import { bearing, distance } from './geo.js';
import { latOf, lonOf, TILE, worldX, worldY } from './mercator.js';
import { FEW } from './reception.js';
import { BANDS, bandOf } from './tracks.js';
import { reader, writer } from './varint.js';
import { number } from './words.js';

export const FLOWN = { level: 14, width: BANDS.length }; // 1.7 km at 47° north. Flights by the lowest height they had there (tracks.js BANDS)
export const HEARD = { level: 13, width: 3 };            // 3.3 km. heard, known, both: see reception.js
const MIN_PX = 12;  // smaller squares are drawn four or more as one
const BORROW = 2;   // levels up to look for enough planes when a square alone has too few
const TOP = 0.98;   // the full colour is for the busiest 2%: one square at the end of a runway would leave the rest pale

const keyOf = (x, y, level) => y * 2 ** level + x;
export const squareOf = (key, level) => ({ x: key % 2 ** level, y: Math.floor(key / 2 ** level) });
const col = (lon, level) => worldX(lon, level) / TILE, row = (lat, level) => worldY(lat, level) / TILE;
export const squareAt = (lat, lon, level) => keyOf(Math.floor(col(lon, level)), Math.floor(row(lat, level)), level);
const middleOf = (key, level) => { const { x, y } = squareOf(key, level); return { lat: latOf((y + 0.5) * TILE, level), lon: lonOf((x + 0.5) * TILE, level) }; };

export function addTo(cells, key, counts) {
  const c = cells.get(key);
  if (c) for (let i = 0; i < c.length; i++) c[i] += counts[i]; else cells.set(key, [...counts]);
}

// The squares one flight went over (points: tracks.js), each once, at the lowest height it had there.
export function addFlight(cells, points, { level, width } = FLOWN) {
  const mine = new Map(), put = (x, y, alt) => { const k = keyOf(Math.floor(x), Math.floor(y), level), b = bandOf(alt); if (!(mine.get(k) <= b)) mine.set(k, b); };
  let a = null;
  for (const p of points) {
    const b = { x: col(p.lon, level), y: row(p.lat, level), alt: p.alt };
    const n = a && !p.gap ? Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 4) : 0;
    for (let i = 1; i < n; i++) { const s = i / n; put(a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s, a.alt == null || b.alt == null ? null : a.alt + (b.alt - a.alt) * s); }
    put(b.x, b.y, b.alt);
    a = b;
  }
  for (const [k, band] of mine) addTo(cells, k, Array.from({ length: width }, (_, i) => +(i === band)));
}

export function packCells(cells) {
  const out = writer();
  let last = 0;
  for (const [key, counts] of [...cells].sort((a, b) => a[0] - b[0])) { out.put(key - last); last = key; counts.forEach(out.put); }
  return out.bytes();
}
export function unpackCells(bytes, width) {
  const from = reader(bytes), cells = new Map();
  for (let key = 0; from.more();) { key += from.get(); cells.set(key, Array.from({ length: width }, from.get)); }
  return cells;
}

// --- on the page ---
// How many levels up the squares have to go to be big enough to see at a map zoom.
export const liftFor = (level, zoom) => Math.max(0, Math.ceil(Math.log2(MIN_PX / (TILE * 2 ** (zoom - level)))));
function lifted(cells, level, by, join) {
  if (!by) return cells;
  const out = new Map(), f = 2 ** by;
  for (const [key, c] of cells) {
    const { x, y } = squareOf(key, level), k = keyOf(Math.floor(x / f), Math.floor(y / f), level - by), had = out.get(k);
    out.set(k, had ? had.map((v, i) => join(v, c[i])) : c);
  }
  return out;
}
const sum = (a, b) => a + b;

function byRank(counts) {
  const sorted = [...counts.values()].sort((a, b) => a - b), top = Math.log1p(sorted[Math.floor((sorted.length - 1) * TOP)] ?? 1);
  return new Map([...counts].map(([k, n]) => [k, Math.min(1, Math.log1p(n) / top)]));
}
// What to draw, `by` levels up: Map key -> 0 (little) to 1 (much). Squares without anything are left out.
// band: only flights at that height, null for all. A flight over two squares made one is not two flights: the busier one counts.
export function flownHeat(cells, by = 0, band = null) {
  const counts = new Map();
  for (const [k, c] of lifted(cells, FLOWN.level, by, Math.max)) { const n = flightsIn(c, band); if (n) counts.set(k, n); }
  return byRank(counts);
}
export const flightsIn = (c, band = null) => (!c ? 0 : band == null ? c.reduce(sum) : c[band]);

// A share needs enough planes: a square with too few takes that of the bigger one around it.
export function heardHeat(cells, by = 0, measure = 'share') {
  const all = Array.from({ length: BORROW + 1 }, (_, i) => lifted(cells, HEARD.level, by + i, sum));
  if (measure !== 'share') return byRank(new Map([...all[0]].filter(([, c]) => c[0]).map(([k, c]) => [k, c[0]])));
  const out = new Map();
  for (const [k, c] of all[0]) {
    if (!c[1]) continue;
    const { x, y } = squareOf(k, HEARD.level - by);
    for (let i = 0; i <= BORROW; i++) {
      const [, known, both] = all[i].get(keyOf(Math.floor(x / 2 ** i), Math.floor(y / 2 ** i), HEARD.level - by - i));
      if (known >= FEW) { out.set(k, both / known); break; }
    }
  }
  return out;
}

// The farthest your antenna heard a plane: { dist (m), bearing }, null when it heard none. Once does not count.
export function farthest(cells, home) {
  let best = null;
  for (const [key, [heard]] of cells) {
    if (heard < 2) continue;
    const m = middleOf(key, HEARD.level), dist = distance(home, m);
    if (!best || dist > best.dist) best = { dist, bearing: bearing(home, m) };
  }
  return best;
}

// One square in two lines, null when there is nothing to say.
export function flownLines(c, band = null) {
  const n = flightsIn(c, band);
  if (!n) return null;
  const low = c.findIndex((v) => v);
  return [`${number.format(n)} flight${n === 1 ? '' : 's'} over here`, band != null ? BANDS[band].name : low ? `all above ${BANDS[low - 1].to} m` : `${number.format(c[0])} ${BANDS[0].name}`];
}
export function heardLines(c, measure = 'share') {
  if (!c) return null;
  const [heard, known, both] = c;
  const times = `Heard ${number.format(heard)} time${heard === 1 ? '' : 's'}`;
  if (!known) return [times, 'no other source had it'];
  if (measure === 'heard') return [times, `another source had a plane here ${number.format(known)} times`];
  return known < FEW ? [`${both} of ${known} heard`, 'too few to say much'] : [`${Math.round((both / known) * 100)}% heard`, `${number.format(both)} of ${number.format(known)} times a plane was here`];
}
