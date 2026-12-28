// Works out the horizon off the main thread: fetching and decoding ~25 elevation tiles and
// tracing 1440 rays takes a few hundred milliseconds of work the view should not wait for.
import { buildHorizon } from '../core/horizon-build.js';
import { encodeHorizon } from '../core/horizon.js';
import { decodeTile } from './decode-tile.js';

self.onmessage = async ({ data }) => {
  if (typeof OffscreenCanvas !== 'function') return self.postMessage({ unsupported: true });
  try {
    const r = await buildHorizon(data, { decode: decodeTile });
    self.postMessage({ result: { ground: r.ground, horizon: encodeHorizon(r.horizon), tiles: r.tiles, failed: r.failed } });
  } catch (e) {
    self.postMessage({ error: String(e?.message ?? e) });
  }
};
