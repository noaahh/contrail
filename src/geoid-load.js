// The geoid grid (core/geoid.js) for the browser, fetched once per scene.
import { parseGeoid } from '../core/geoid.js';

export const GEOID_URL = new URL('../core/assets/egm2008-30min.bin', import.meta.url);

// Gzip-compressed on disk. A server that sends it with Content-Encoding: gzip has already unpacked it.
export async function loadGeoid(url = GEOID_URL, fetchFn = fetch) {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  let bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  }
  return parseGeoid(bytes);
}
