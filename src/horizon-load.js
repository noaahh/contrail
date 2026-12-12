// The horizon for home: from this browser's storage when it was worked out before for the same
// place, eye height and source, else built in a worker (horizon-worker.js) and kept. It is derived
// from your location, so it stays in the browser, never in the app's files.
import { buildHorizon } from './horizon-build.js';
import { decodeHorizon, encodeHorizon, flatHorizon } from './horizon.js';

const KEY = 'plane-gazing:horizon', VERSION = 3;

// config: GET /api/config. geoid: geoid.js. Resolves { ground (ellipsoidal m at home), horizon,
// state: 'ready' | 'flat' (no data) | 'none' (no elevation source configured) }.
export async function loadHorizon(config, geoid, { storage = globalThis.localStorage, signal } = {}) {
  const { lat, lon, alt, eyeHeightM } = config.location, src = config.elevation;
  const N = geoid.undulation(lat, lon), toEllipsoid = src?.datum === 'ellipsoid' ? 0 : N;
  const fallback = { ground: (alt ?? 0) + N, horizon: flatHorizon(eyeHeightM) };
  if (!src) return { ...fallback, state: 'none' };
  const id = [VERSION, lat.toFixed(5), lon.toFixed(5), eyeHeightM, alt, src.url, src.maximumLevel].join('|');
  try {
    const kept = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (kept?.id === id) return { ground: kept.ground + toEllipsoid, horizon: decodeHorizon(kept.horizon), state: 'ready' };
  } catch {}
  // location.alt is above sea level; the tiles may count from the ellipsoid.
  const msg = { lat, lon, eyeHeightM, ground: alt == null ? null : alt + N - toEllipsoid, source: src };
  let r;
  try {
    r = await inWorker(msg, signal) ?? await onMain(msg);
  } catch (e) {
    console.warn('horizon unavailable, drawing it flat', e);
    return { ...fallback, state: 'flat' };
  }
  try { storage?.setItem(KEY, JSON.stringify({ id, ground: r.ground, horizon: r.horizon })); } catch {}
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

async function onMain(msg) {
  const r = await buildHorizon(msg);
  return { ground: r.ground, horizon: encodeHorizon(r.horizon) };
}
