// The horizon over home for the server's own predictions, from the same elevation tiles as the
// browser's (core/horizon-build.js), worked out once and kept in the data directory: it is derived
// from home's position, so it stays there. Bun decodes the tiles itself.
import { readFileSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, inflateSync } from 'node:zlib';
import { USER_AGENT } from './aircraft.js';
import { parseGeoid } from '../core/geoid.js';
import { decodeTerrarium } from '../core/terrarium.js';
import { buildHorizon } from '../core/horizon-build.js';
import { decodeHorizon, encodeHorizon } from '../core/horizon.js';

const VERSION = 1, RETRY_MS = 30 * 60000;

export const readGeoid = () => parseGeoid(gunzipSync(readFileSync(new URL('../core/assets/egm2008-30min.bin', import.meta.url))));

// An 8 bit RGB or RGBA PNG without interlacing, which is what Bun.Image writes, to RGBA.
export function decodePng(buf) {
  let width = 0, height = 0, n = 0;
  const data = [];
  for (let o = 8; o < buf.length;) {
    const len = buf.readUInt32BE(o), type = buf.toString('latin1', o + 4, o + 8), body = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      n = { 2: 3, 6: 4 }[body[9]];
      if (!n || body[8] !== 8 || body[12]) throw new Error('unexpected PNG format');
    } else if (type === 'IDAT') data.push(body);
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * n, px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1), filter = raw[from], row = y * stride;
    for (let i = 0; i < stride; i++) {
      const left = i >= n ? px[row + i - n] : 0, up = y ? px[row + i - stride] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const corner = i >= n && y ? px[row + i - stride - n] : 0, p = left + up - corner;
        const a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner);
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      px[row + i] = raw[from + 1 + i] + add;
    }
  }
  if (n === 4) return { width, height, rgba: px };
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (let i = 0; i < width * height; i++) rgba.set(px.subarray(i * 3, i * 3 + 3), i * 4);
  return { width, height, rgba };
}

// Bun.Image reads WebP and PNG but hands out only encoded images, so the pixels come by way of
// PNG, which is lossless. Under Node (Vite without --bun) there is no decoder: a flat horizon.
export async function decodeTile(bytes) {
  const { width, rgba } = decodePng(Buffer.from(await new Bun.Image(bytes).png().bytes()));
  return { heights: decodeTerrarium(rgba), size: width };
}

// config: server/config.js. get() starts the work the first time it is asked for: it fetches about
// 25 tiles around home, so not before something needs it. onReady({ horizon, ground: ellipsoidal m }).
// state(): 'loading' | 'ready' | 'flat' (no elevation data, tried again later) | 'none' (switched off).
export function createHorizon(config, { geoid, onReady, fetch = globalThis.fetch, decode = decodeTile, now = Date.now }) {
  const { lat, lon, alt, altGiven, eyeHeightM } = config.location, src = config.elevation;
  const file = config.dataDir && join(config.dataDir, 'horizon.json');
  const id = src && [VERSION, lat, lon, eyeHeightM, altGiven ? alt : null, src.url, src.maximumLevel, src.datum].join('|');
  let state = src ? 'loading' : 'none', pending = null, retryAt = 0;

  async function load() {
    const N = geoid.undulation(lat, lon), toEllipsoid = src.datum === 'ellipsoid' ? 0 : N;
    const done = (ground, horizon) => { state = 'ready'; onReady({ horizon, ground: ground + toEllipsoid }); };
    try {
      const kept = JSON.parse(await readFile(file, 'utf8'));
      if (kept.id === id && Number.isFinite(kept.ground)) return done(kept.ground, decodeHorizon(kept.horizon));
    } catch {} // none yet, or not readable: worked out again
    try {
      const r = await buildHorizon({ lat, lon, eyeHeightM, ground: altGiven ? alt + N - toEllipsoid : null, source: src }, {
        decode, fetchFn: (url) => fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(15000) }),
      });
      done(r.ground, r.horizon);
      if (r.failed) { retryAt = now() + RETRY_MS; console.warn(`horizon: ${r.failed} elevation tiles failed, trying again later`); return; }
      if (!file) return;
      await writeFile(`${file}.tmp`, JSON.stringify({ id, ground: r.ground, horizon: encodeHorizon(r.horizon) }));
      await rename(`${file}.tmp`, file);
    } catch (e) {
      retryAt = now() + RETRY_MS;
      if (state !== 'ready') state = 'flat';
      console.warn(`horizon: ${e.message}`);
    }
  }

  return {
    state: () => state,
    // Resolves once there is nothing more to wait for; most callers don't.
    get() {
      const wanted = src && !pending && (state === 'loading' || (retryAt && now() >= retryAt));
      if (wanted) { retryAt = 0; pending = load().finally(() => { pending = null; }); }
      return pending ?? Promise.resolve();
    },
  };
}

// Home's own horizon, one for everything on the server that needs it. Nothing is read or fetched until
// use(fn): fn({ horizon, ground }) is called once it is there, and again if it is worked out anew.
export function createHomeHorizon(config, { fetch } = {}) {
  const users = [];
  let geoid = null, source = null, latest = null;
  return {
    geoid: () => (geoid ??= readGeoid()),
    use(fn) {
      users.push(fn);
      if (latest) fn(latest);
      source ??= createHorizon(config, { geoid: this.geoid(), fetch, onReady: (h) => { latest = h; for (const u of users) u(h); } });
      return source.get();
    },
    get: () => source?.get(),
    state: () => source?.state() ?? (config.elevation ? 'loading' : 'none'),
  };
}
