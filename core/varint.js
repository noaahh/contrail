// Whole numbers in as few bytes as they need, for what is stored by the million (tracks.js, heat.js).
export function writer() {
  const out = [];
  return { put(v) { while (v > 127) { out.push((v % 128) + 128); v = Math.floor(v / 128); } out.push(v); }, bytes: () => Uint8Array.from(out) };
}
export function reader(bytes) {
  let i = 0;
  return { more: () => i < bytes.length, get() { let v = 0, k = 1, b; do { b = bytes[i++]; v += (b & 127) * k; k *= 128; } while (b > 127); return v; } };
}
export const fromText = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
