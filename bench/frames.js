// Mode S / ADS-B frame encoder and Beast binary framer for the fake receiver (bench/receiver.js).
// Uses parity() and nl() from core/mode-s.js so the CRC and zone math exist in one place.
import { nl, parity } from '../core/mode-s.js';

const RAD = Math.PI / 180;
const CPR_MAX = 131072;
const CALLSIGN_CHARS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ##### ###############0123456789######';
const CHAR_CODE = new Map([...CALLSIGN_CHARS].map((ch, i) => [ch, i]).filter(([ch]) => ch !== '#'));

const mod = (x, y) => x - y * Math.floor(x / y);

export function parseIcao(hex) {
  return parseInt(String(hex).replace(/^~/, ''), 16) & 0xffffff;
}

export function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

// Write `width` bits of unsigned `val` at 1-based inclusive bit start `from`.
function putBits(bytes, from, width, val) {
  for (let i = 0; i < width; i++) {
    const bit = (val >>> (width - 1 - i)) & 1;
    if (!bit) continue;
    const pos = from - 1 + i;
    bytes[pos >> 3] |= 1 << (7 - (pos & 7));
  }
}

function writeParity(bytes, xor = 0) {
  const n = bytes.length - 3;
  bytes[n] = (xor >>> 16) & 0xff;
  bytes[n + 1] = (xor >>> 8) & 0xff;
  bytes[n + 2] = xor & 0xff;
  const p = parity(bytes);
  bytes[n] = (p >>> 16) & 0xff;
  bytes[n + 1] = (p >>> 8) & 0xff;
  bytes[n + 2] = p & 0xff;
  return bytes;
}

function binToGray(b) {
  return b ^ (b >> 1);
}

// 12-bit Gillham code for altitudes above 50,175 ft (100 ft steps, Q = 0).
function encodeGillham(altFt) {
  const steps = Math.round(altFt / 100) + 13;
  if (steps < 1) return 0;
  let five = Math.floor((steps - 1) / 5);
  let one = steps - five * 5; // 1..5
  if (five & 1) one = 6 - one;
  if (one === 5) one = 7;
  const g5 = binToGray(five), g1 = binToGray(one);
  const d2 = (g5 >> 7) & 1, d4 = (g5 >> 6) & 1, a1 = (g5 >> 5) & 1, a2 = (g5 >> 4) & 1;
  const a4 = (g5 >> 3) & 1, b1 = (g5 >> 2) & 1, b2 = (g5 >> 1) & 1, b4 = g5 & 1;
  const c1 = (g1 >> 2) & 1, c2 = (g1 >> 1) & 1, c4 = g1 & 1;
  return (c1 << 11) | (a1 << 10) | (c2 << 9) | (a2 << 8) | (c4 << 7) | (a4 << 6) | (b1 << 5) | (b2 << 3) | (d2 << 2) | (b4 << 1) | d4;
}

// 12-bit Mode S altitude (DF17 airborne position). 25 ft Q=1 up to 50,175 ft, Gillham above.
function encodeAlt12(altFt) {
  if (!Number.isFinite(altFt)) return 0;
  if (altFt >= -1000 && altFt <= 50175) {
    const n = Math.max(0, Math.min(2047, Math.round((altFt + 1000) / 25)));
    return ((n & 0x7f0) << 1) | 0x010 | (n & 0x00f);
  }
  return encodeGillham(altFt);
}

// 13-bit Mode S altitude (DF4 / DF20): inserts M=0 bit between bit 6 and bit 7 of the 12-bit code.
function encodeAlt13(altFt) {
  const ac12 = encodeAlt12(altFt);
  return ((ac12 & 0xfc0) << 1) | (ac12 & 0x03f);
}

// 13-bit Mode A squawk (DF5 / DF21): four octal digits A B C D.
function encodeSquawk13(squawk) {
  const s = String(squawk ?? '0000').padStart(4, '0').slice(-4);
  const [a, b, c, d] = [...s].map((ch) => (parseInt(ch, 10) || 0) & 7);
  const bit = (v, i) => (v >> i) & 1;
  return (bit(c, 0) << 12) | (bit(a, 0) << 11) | (bit(c, 1) << 10) | (bit(a, 1) << 9)
    | (bit(c, 2) << 8) | (bit(a, 2) << 7)
    | (bit(b, 0) << 5) | (bit(d, 0) << 4) | (bit(b, 1) << 3) | (bit(d, 1) << 2)
    | (bit(b, 2) << 1) | bit(d, 2);
}

// DF17 TC 4: aircraft identity (callsign).
export function encodeIdentity(a) {
  const bytes = new Uint8Array(14);
  putBits(bytes, 1, 5, 17);
  putBits(bytes, 6, 3, 5); // CA 5: airborne
  putBits(bytes, 9, 24, parseIcao(a.hex));
  putBits(bytes, 33, 5, 4); // TC 4
  putBits(bytes, 38, 3, 0); // EC 0
  const callsign = String(a.flight ?? '').toUpperCase().padEnd(8, ' ').slice(0, 8);
  for (let i = 0; i < 8; i++) {
    putBits(bytes, 41 + i * 6, 6, CHAR_CODE.get(callsign[i]) ?? 32);
  }
  return writeParity(bytes);
}

// DF17 TC 11: airborne position (barometric altitude) with CPR even (odd=false) or odd (odd=true).
export function encodePosition(a, odd = false) {
  const bytes = new Uint8Array(14);
  putBits(bytes, 1, 5, 17);
  putBits(bytes, 6, 3, 5);
  putBits(bytes, 9, 24, parseIcao(a.hex));
  putBits(bytes, 33, 5, 11); // TC 11: airborne position, baro altitude
  putBits(bytes, 38, 2, 0);  // SS 0
  putBits(bytes, 40, 1, 0);  // SAF 0
  putBits(bytes, 41, 12, encodeAlt12(a.alt_baro));
  putBits(bytes, 53, 1, 0);  // T 0
  putBits(bytes, 54, 1, odd ? 1 : 0);

  const dLat = 360 / (odd ? 59 : 60);
  const yz = Math.floor(CPR_MAX * mod(a.lat, dLat) / dLat + 0.5) % CPR_MAX;
  // Quantized latitude determines NL, so encoder and decoder agree near zone boundaries.
  const rLat = dLat * (yz / CPR_MAX + Math.floor(a.lat / dLat));
  const ni = Math.max(nl(rLat) - (odd ? 1 : 0), 1);
  const dLon = 360 / ni;
  const xz = Math.floor(CPR_MAX * mod(a.lon, dLon) / dLon + 0.5) % CPR_MAX;

  putBits(bytes, 55, 17, yz);
  putBits(bytes, 72, 17, xz);
  return writeParity(bytes);
}

// DF17 TC 19 subtype 1 (or 2 if supersonic): airborne ground velocity and vertical rate.
export function encodeVelocity(a) {
  const bytes = new Uint8Array(14);
  putBits(bytes, 1, 5, 17);
  putBits(bytes, 6, 3, 5);
  putBits(bytes, 9, 24, parseIcao(a.hex));
  putBits(bytes, 33, 5, 19);

  const hasGs = Number.isFinite(a.gs) && Number.isFinite(a.track);
  const vx = hasGs ? a.gs * Math.sin(a.track * RAD) : 0;
  const vy = hasGs ? a.gs * Math.cos(a.track * RAD) : 0;
  const mult = Math.abs(vx) > 1022 || Math.abs(vy) > 1022 ? 4 : 1;
  putBits(bytes, 38, 3, mult === 4 ? 2 : 1); // subtype 1 or 2
  putBits(bytes, 41, 1, 0); // IC
  putBits(bytes, 42, 1, 0); // IFR
  putBits(bytes, 43, 3, 2); // NACv

  if (hasGs) {
    putBits(bytes, 46, 1, vx < 0 ? 1 : 0);
    putBits(bytes, 47, 10, Math.min(1023, Math.round(Math.abs(vx) / mult) + 1));
    putBits(bytes, 57, 1, vy < 0 ? 1 : 0);
    putBits(bytes, 58, 10, Math.min(1023, Math.round(Math.abs(vy) / mult) + 1));
  }

  const vs = Number.isFinite(a.baro_rate) ? a.baro_rate : (Number.isFinite(a.geom_rate) ? a.geom_rate : null);
  putBits(bytes, 68, 1, Number.isFinite(a.baro_rate) ? 1 : 0);
  if (vs != null) {
    putBits(bytes, 69, 1, vs < 0 ? 1 : 0);
    putBits(bytes, 70, 9, Math.min(511, Math.round(Math.abs(vs) / 64) + 1));
  }

  if (Number.isFinite(a.alt_geom) && Number.isFinite(a.alt_baro)) {
    const diff = a.alt_geom - a.alt_baro;
    putBits(bytes, 81, 1, diff < 0 ? 1 : 0);
    putBits(bytes, 82, 7, Math.min(127, Math.round(Math.abs(diff) / 25) + 1));
  }
  return writeParity(bytes);
}

// DF11: all-call acquisition squitter (interrogator ID 0).
export function encodeAllCall(a) {
  const bytes = new Uint8Array(7);
  putBits(bytes, 1, 5, 11);
  putBits(bytes, 6, 3, 5);
  putBits(bytes, 9, 24, parseIcao(a.hex));
  return writeParity(bytes);
}

// DF4: surveillance altitude reply (address mixed into parity).
export function encodeAltitude(a) {
  const bytes = new Uint8Array(7);
  putBits(bytes, 1, 5, 4);
  putBits(bytes, 20, 13, encodeAlt13(a.alt_baro));
  return writeParity(bytes, parseIcao(a.hex));
}

// DF5: surveillance identity (squawk) reply (address mixed into parity).
export function encodeSquawk(a) {
  const bytes = new Uint8Array(7);
  putBits(bytes, 1, 5, 5);
  putBits(bytes, 20, 13, encodeSquawk13(a.squawk));
  return writeParity(bytes, parseIcao(a.hex));
}

// Choose and encode the frame for message slot `slot` of a plane heard by bench/antenna.js.
// Non-mute (ADS-B): 0 even pos, 1 odd pos, 2-3 velocity, 4 identity, 5 all-call.
// Mute (Mode S only): 0 all-call, 1 DF4 altitude, 2 DF5 squawk.
export function encodeSlot(a, slot, mute) {
  if (mute) {
    if (slot === 0) return encodeAllCall(a);
    if (slot === 1) return encodeAltitude(a);
    return a.squawk != null ? encodeSquawk(a) : encodeAltitude(a);
  }
  if (slot === 0) return encodePosition(a, false);
  if (slot === 1) return encodePosition(a, true);
  if (slot === 2 || slot === 3) return Number.isFinite(a.gs) && Number.isFinite(a.track) ? encodeVelocity(a) : encodeAllCall(a);
  if (slot === 4) return a.flight ? encodeIdentity(a) : encodeAllCall(a);
  return encodeAllCall(a);
}

// Mode S signal level (dBFS) to Beast 8-bit signal byte: byte = sqrt(power) * 255.
export function levelToBeastByte(levelDbfs) {
  if (!Number.isFinite(levelDbfs)) return 0;
  const power = 10 ** (levelDbfs / 10);
  return Math.max(1, Math.min(255, Math.round(Math.sqrt(power) * 255)));
}

// Encode one Mode S frame (2, 7 or 14 bytes) into Mode-S Beast binary format:
// 0x1a, type ('1'|'2'|'3'), 6-byte 12 MHz timestamp, 1-byte signal, payload; every 0x1a after type is doubled.
export function encodeBeast(bytes, timestampMs, levelDbfs) {
  const type = bytes.length === 14 ? 0x33 : bytes.length === 7 ? 0x32 : bytes.length === 2 ? 0x31 : 0;
  if (!type) throw new Error(`unsupported Beast payload length: ${bytes.length}`);

  const ticks = BigInt(Math.round(timestampMs * 12000)) & 0xffffffffffffn;
  const body = new Uint8Array(7 + bytes.length);
  for (let i = 0; i < 6; i++) body[i] = Number((ticks >> BigInt((5 - i) * 8)) & 0xffn);
  body[6] = levelToBeastByte(levelDbfs);
  body.set(bytes, 7);

  let esc = 0;
  for (let i = 0; i < body.length; i++) if (body[i] === 0x1a) esc++;
  const out = new Uint8Array(2 + body.length + esc);
  out[0] = 0x1a;
  out[1] = type;
  for (let i = 0, j = 2; i < body.length; i++) {
    out[j++] = body[i];
    if (body[i] === 0x1a) out[j++] = 0x1a;
  }
  return out;
}
