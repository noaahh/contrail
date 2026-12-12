// Geoid undulation N: how far mean sea level (the EGM2008 geoid) lies above the WGS84 ellipsoid.
// ADS-B alt_geom and the sky view's positions are ellipsoidal heights, maps and elevation models give
// heights above sea level: ellipsoidal = above sea level + N. N runs from -107 m (south of India)
// to +86 m (New Guinea), about +48 m around Zurich.
// The grid is src/assets/egm2008-30min.bin, built by scripts/build-geoid.py from NGA's EGM2008.

export const GEOID_URL = new URL('./assets/egm2008-30min.bin', import.meta.url);

// rows x cols nodes from 90N to 90S and from 180W eastwards, values in metres.
export function createGeoid(rows, cols, values) {
  const dLat = 180 / (rows - 1), dLon = 360 / cols;
  return {
    undulation(lat, lon) {
      const fi = Math.min(Math.max((90 - lat) / dLat, 0), rows - 1);
      const i = Math.min(Math.floor(fi), rows - 2), u = fi - i;
      const fj = ((((lon + 180) % 360) + 360) % 360) / dLon;
      const j = Math.floor(fj) % cols, v = fj - Math.floor(fj), j1 = (j + 1) % cols;
      const a = values[i * cols + j], b = values[i * cols + j1];
      const c = values[(i + 1) * cols + j], d = values[(i + 1) * cols + j1];
      return (1 - u) * ((1 - v) * a + v * b) + u * ((1 - v) * c + v * d);
    },
  };
}

// The decompressed file: int16 [rows, cols, unitsPerMetre, 0], then each row as differences.
export function parseGeoid(buffer) {
  const raw = new Int16Array(buffer.buffer ?? buffer, buffer.byteOffset ?? 0, (buffer.byteLength >> 1));
  const [rows, cols, units] = raw;
  if (!(rows > 1 && cols > 1 && units > 0) || raw.length !== 4 + rows * cols) throw new Error('not a geoid grid');
  const values = new Float32Array(rows * cols);
  for (let i = 0; i < rows; i++) {
    let v = 0;
    for (let j = 0; j < cols; j++) values[i * cols + j] = (v += raw[4 + i * cols + j]) / units;
  }
  return createGeoid(rows, cols, values);
}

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

// When the grid cannot be loaded: no correction, which is off by N.
export const NO_GEOID = { undulation: () => 0, missing: true };
