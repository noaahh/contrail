// Builds the horizon of one place from elevation tiles (horizon.js does the maths), in the browser's
// worker (src/horizon-load.js) and on the server (server/horizon.js). Three rings of
// tiles, coarser further out: about 25 tiles (5 MB with Mapterhorn) once per place.
import { computeHorizon, MAX_M } from './horizon.js';
import { createSampler, tileUrl, tilesAround } from './elevation.js';

// source: config `elevation`. ground: metres above the source's datum to use instead of the tiles
// (config location.alt), or null. Resolves { ground, horizon, tiles, failed }; rejects when there
// is no elevation data at home.
// decode: image bytes => { heights, size }. rings: [level, radius m], finest first.
export const RINGS = [[12, 6000], [9, 55000], [7, MAX_M + 5000]];
const levelled = (rings, source) => rings.map(([z, r]) => [Math.min(z, source.maximumLevel), r]);

// The tiles a place needs, each once.
export function horizonTiles({ lat, lon, source }, want = RINGS) {
  const seen = new Set(), list = [];
  for (const [z, r] of levelled(want, source)) for (const t of tilesAround(lat, lon, r, z)) {
    const key = `${t.z}/${t.x}/${t.y}`;
    if (!seen.has(key)) { seen.add(key); list.push(t); }
  }
  return list;
}

// The horizon from decoded tiles ("z/x/y" -> { heights, size }): all the work and no waiting, so the
// phone can run it on another thread. failed: how many tiles could not be had.
export function horizonFrom({ lat, lon, eyeHeightM, ground = null, source }, tiles, failed = 0, want = RINGS) {
  const rings = levelled(want, source), levels = [...new Set(rings.map(([z]) => z))].sort((a, b) => b - a);
  const heightAt = createSampler(tiles, levels);
  const here = ground ?? heightAt(lat, lon);
  if (!Number.isFinite(here)) throw new Error(failed ? `elevation tiles unavailable (${failed} failed)` : 'no elevation data here');
  // Each distance from the finest ring that covers it all round (a tile edge is not a circle).
  const zFor = (d) => (rings.find(([, r]) => d < r * 0.92) ?? rings[rings.length - 1])[0];
  const horizon = computeHorizon({ heightAt: (la, lo, d) => heightAt(la, lo, zFor(d)), lat, lon, eye: here + eyeHeightM });
  return { ground: here, horizon, tiles: tiles.size, failed };
}

// Fetches the tiles of a list, a few at a time. get: tile => what horizonFrom() needs of it, or null
// where there is no such tile (the sea, outside a regional source); throwing counts as failed.
/** @param {any[]} list @param {(t: any) => Promise<any>} get @param {{ concurrency?: number, signal?: AbortSignal }} [options] */
export async function fetchTiles(list, get, { concurrency = 6, signal } = {}) {
  const tiles = new Map();
  let failed = 0, next = 0;
  async function worker() {
    while (next < list.length && !signal?.aborted) {
      const t = list[next++];
      try { const tile = await get(t); if (tile) tiles.set(`${t.z}/${t.x}/${t.y}`, tile); } catch { failed++; }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { tiles, failed };
}

export async function buildHorizon(place, { decode, fetchFn = fetch, concurrency = 6, rings = RINGS } = {}) {
  const { tiles, failed } = await fetchTiles(horizonTiles(place, rings), async (t) => {
    const res = await fetchFn(tileUrl(place.source.url, t.z, t.x, t.y));
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${res.status}`);
    return decode(await res.arrayBuffer());
  }, { concurrency });
  return horizonFrom(place, tiles, failed, rings);
}
