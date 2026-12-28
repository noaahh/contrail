// The horizon where you stand: from this browser's storage when it was worked out before for the
// same place, eye height and source, else built in a worker (horizon-worker.js) and kept, the last
// few places at once so going between home and elsewhere does not build them again. It is derived
// from your location, so it stays in the browser, never in the app's files.
import { buildHorizon } from '../core/horizon-build.js';
import { decodeHorizon, encodeHorizon, flatHorizon } from '../core/horizon.js';
import { decodeTile } from './decode-tile.js';

const KEY = 'plane-gazing:horizon', VERSION = 3, KEEP = 4;

// config: GET /api/config. geoid: geoid.js. Resolves { ground (ellipsoidal m at home), horizon,
// state: 'ready' | 'flat' (no data) | 'none' (no elevation source configured) }.
export async function loadHorizon(config, geoid, { storage = globalThis.localStorage, signal, fetchFn, decode } = {}) {
  const { lat, lon, alt, eyeHeightM } = config.location, src = config.elevation;
  const N = geoid.undulation(lat, lon), toEllipsoid = src?.datum === 'ellipsoid' ? 0 : N;
  const fallback = { ground: (alt ?? 0) + N, horizon: flatHorizon(eyeHeightM) };
  if (!src) return { ...fallback, state: 'none' };
  const id = [VERSION, lat.toFixed(5), lon.toFixed(5), eyeHeightM, alt, src.url, src.maximumLevel, src.datum].join('|');
  let kept = [];
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? 'null');
    const raw = Array.isArray(v) ? v : v ? [v] : []; // one entry before several were kept
    kept = raw.filter((k) => k && typeof k === 'object' && typeof k.id === 'string' && typeof k.ground === 'number' && Number.isFinite(k.ground) && k.horizon && typeof k.horizon === 'object');
    const hit = kept.find((k) => k.id === id);
    if (hit) {
      try {
        return { ground: hit.ground + toEllipsoid, horizon: decodeHorizon(hit.horizon), state: 'ready' };
      } catch {
        kept = kept.filter((k) => k !== hit);
      }
    }
  } catch { kept = []; }
  // location.alt is above sea level; the tiles may count from the ellipsoid.
  const msg = { lat, lon, eyeHeightM, ground: alt == null ? null : alt + N - toEllipsoid, source: src };
  let r;
  try {
    r = (fetchFn || decode ? null : await inWorker(msg, signal)) ?? await onMain(msg, { fetchFn, decode });
  } catch (e) {
    console.warn('horizon unavailable, drawing it flat', e);
    return { ...fallback, state: 'flat' };
  }
  if (!r.failed) {
    const entries = [{ id, ground: r.ground, horizon: r.horizon }, ...kept.filter((k) => k?.id !== id)].slice(0, KEEP);
    try { storage?.setItem(KEY, JSON.stringify(entries)); } catch {}
  }
  return { ground: r.ground + toEllipsoid, horizon: decodeHorizon(r.horizon), state: 'ready' };
}

// undefined when the worker cannot decode images (no OffscreenCanvas there): then on the main thread.
function inWorker(msg, signal) {
  let worker;
  try { worker = new Worker(new URL('./horizon-worker.js', import.meta.url), { type: 'module' }); } catch { return Promise.resolve(undefined); }
  return new Promise((resolve, reject) => {
    const done = () => worker.terminate();
    signal?.addEventListener('abort', () => { done(); reject(new Error('aborted')); }, { once: true });
    worker.onerror = (e) => { done(); resolve(undefined); e.preventDefault?.(); };
    worker.onmessage = ({ data }) => {
      done();
      if (data.unsupported) resolve(undefined);
      else if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.postMessage(msg);
  });
}

async function onMain(msg, { fetchFn, decode = decodeTile } = {}) {
  const r = await buildHorizon(msg, { decode, ...(fetchFn && { fetchFn }) });
  return { ground: r.ground, horizon: encodeHorizon(r.horizon), failed: r.failed };
}
