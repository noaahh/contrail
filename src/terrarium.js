// Terrarium-encoded elevation pixels -> metres: R * 256 + G + B / 256 - 32768.
export function decodeTerrarium(rgba, out = new Float32Array(rgba.length >> 2)) {
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = rgba[p] * 256 + rgba[p + 1] + rgba[p + 2] / 256 - 32768;
  return out;
}
