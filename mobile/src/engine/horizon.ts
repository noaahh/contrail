import { tileUrl } from '@core/elevation.js';
import { horizonFrom, horizonTiles } from '@core/horizon-build.js';
import { decodeHorizon, encodeHorizon, flatHorizon, NONE } from '@core/horizon.js';
import { nearField } from '@core/near-field.js';
import { decodeTerrarium } from '@core/terrarium.js';
import type { Config } from '../lib/server';

// The hills around a place: from the phone's storage when they were worked out before, else from
// elevation tiles, on another thread. Kept by place, eye height and source, a few at a time.
export type Horizon = { azStep: number; flat?: boolean; bands: { from: number; to: number; angle: Float32Array; at: Uint16Array }[] };
export type Hills = { ground: number; horizon: Horizon; state: 'ready' | 'flat' | 'none' };
type Tile = { rgba: Uint8Array; size: number };
type Location = Config['location'];
export type Geoid = { undulation(lat: number, lon: number): number };
const KEY = 'horizon', VERSION = 1, KEEP = 6, AT_ONCE = 6, TILES = 60, NEAR_M = 60;

// The heavy half. Tiles as they came out of the image: the exact bytes, which are the heights.
function work(place: any, tiles: [string, Tile][], failed: number) {
  'worklet';
  const heights = new Map(tiles.map(([k, t]) => { 'worklet'; return [k, { heights: decodeTerrarium(t.rgba), size: t.size }] as const; }));
  const r = horizonFrom(place, heights, failed) as any;
  return { ground: r.ground as number, horizon: r.horizon as Horizon };
}

export function createHorizons({ store, fetchTile, run, geoid }: {
  store: { get(key: string): string | null; set(key: string, value: string): void };
  fetchTile: (url: string, signal: AbortSignal) => Promise<Tile | null>; // null: there is no such tile
  run: <A extends unknown[], R>(fn: (...args: A) => R, ...args: A) => Promise<R>;
  geoid: () => Promise<Geoid>;
}) {
  type Kept = { id: string; lat: number; lon: number; ground: number; horizon: any };
  const read = (): Kept[] => { try { const v = JSON.parse(store.get(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const tiles = new Map<string, Tile>(); // the latest, so a few steps on nothing is fetched again
  const idOf = (l: Location, src: any) => [VERSION, l.eyeHeightM, l.alt, src.url, src.maximumLevel].join('|');
  const near = (k: Kept, l: Location) => Math.hypot((k.lat - l.lat) * 111195, (k.lon - l.lon) * 111195 * Math.cos((l.lat * Math.PI) / 180)) < NEAR_M;

  // Rejects only when it was cancelled.
  async function load(location: Location, source: Config['elevation'], signal: AbortSignal): Promise<Hills> {
    const N = (await geoid()).undulation(location.lat, location.lon), up = source?.datum === 'ellipsoid' ? 0 : N;
    const flat = (state: Hills['state']): Hills => ({ ground: (location.alt ?? 0) + N, horizon: flatHorizon(location.eyeHeightM) as Horizon, state });
    if (!source) return flat('none');
    const id = idOf(location, source), kept = read(), hit = kept.find((k) => k.id === id && near(k, location));
    if (hit) try { return { ground: hit.ground + up, horizon: decodeHorizon(hit.horizon) as Horizon, state: 'ready' }; } catch { /* worked out again */ }
    const place = { lat: location.lat, lon: location.lon, eyeHeightM: location.eyeHeightM, ground: location.alt == null ? null : location.alt + N - up, source };
    const got: [string, Tile][] = [], list = horizonTiles(place) as { z: number; x: number; y: number }[];
    let failed = 0, next = 0;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < list.length && !signal.aborted) {
        const t = list[next++], url = tileUrl(source.url, t.z, t.x, t.y) as string;
        try {
          const tile = tiles.get(url) ?? await fetchTile(url, signal);
          if (!tile) continue;
          tiles.delete(url); tiles.set(url, tile);
          got.push([`${t.z}/${t.x}/${t.y}`, tile]);
        } catch { failed++; }
      }
    }));
    for (const url of tiles.keys()) { if (tiles.size <= TILES) break; tiles.delete(url); }
    if (signal.aborted) throw new Error('cancelled');
    try {
      const r = await run(work, place, got, failed);
      if (signal.aborted) throw new Error('cancelled');
      if (!failed) try { store.set(KEY, JSON.stringify([{ id, lat: location.lat, lon: location.lon, ground: r.ground, horizon: encodeHorizon(r.horizon) }, ...kept.filter((k) => !(k.id === id && near(k, location)))].slice(0, KEEP))); } catch { /* full: only slower next time */ }
      return { ground: r.ground + up, horizon: r.horizon, state: 'ready' };
    } catch (e) {
      if (signal.aborted) throw e;
      console.warn('horizon unavailable', e);
      return flat('flat');
    }
  }
  return { load };
}

// The skyline as a picture for the shader: a column per quarter degree; rows are the five
// distance bands, then trees and roofs of the blocked sectors. Angles are 16 bits: the high byte in
// these rows, the low byte in as many below them, each as a grey. A canvas in another colour space
// (Display P3 is Skia's default on iOS) mixes red, green and blue on the way to the shader, and
// leaves greys as they are.
export const ROWS = 7;
export const code = (deg: number) => Math.round(((Math.min(90, Math.max(-90, deg)) + 90) / 180) * 65535);
export function skyline(h: Horizon, blocked: [number, number, number][]): { width: number; height: number; bytes: Uint8Array } {
  const n = h.bands[0].angle.length, bytes = new Uint8Array(n * ROWS * 2 * 4).fill(255);
  const rows = h.bands.map((b, i) => Float32Array.from(b.angle, (a) => (a <= NONE ? (i === 0 || i === h.bands.length - 1 ? -0.3 : -30) : Math.max(a, -60))));
  if (h.flat) rows[0].fill(-90);
  const trees = new Float32Array(n).fill(-90), roofs = new Float32Array(n).fill(-90);
  for (const [from, to, below] of blocked) {
    const f = nearField(from, to, below) as { trees: number[][]; roofs: number[][][] };
    trace(trees, f.trees, h.azStep);
    for (const r of f.roofs) trace(roofs, r, h.azStep);
  }
  [...rows, trees, roofs].forEach((row, j) => row.forEach((deg, i) => {
    const v = code(deg), o = (j * n + i) * 4;
    bytes.fill(v >> 8, o, o + 3); bytes.fill(v & 255, o + n * ROWS * 4, o + n * ROWS * 4 + 3);
  }));
  return { width: n, height: ROWS * 2, bytes };
}
// The top of an outline ([azimuth, elevation] along rising azimuth) at every column it covers.
function trace(row: Float32Array, pts: number[][], step: number) {
  for (let i = 1; i < pts.length; i++) {
    const [a0, e0] = pts[i - 1], [a1, e1] = pts[i];
    if (a1 <= a0) continue;
    for (let k = Math.ceil(a0 / step); k * step <= a1; k++) {
      const c = ((k % row.length) + row.length) % row.length;
      row[c] = Math.max(row[c], e0 + ((e1 - e0) * (k * step - a0)) / (a1 - a0));
    }
  }
}
