// Mode S and ADS-B frame decoder and CPR position solver (levels 1 and 2 of docs/station.md).
// Pure JS with no Node or DOM APIs, shared by the server, web app and fake receiver.
// Exists to explain frames field by field; readsb still owns tracking and error correction.

export const PAIR_MS = 10000; // max age gap between an even and odd airborne CPR pair

const POLY = 0xfff409;
const NZ = 15;
const D_LAT_EVEN = 360 / (4 * NZ);      // 6 deg
const D_LAT_ODD = 360 / (4 * NZ - 1);   // 6.10169... deg
const CPR_MAX = 131072;                 // 2^17

const CALLSIGN_CHARS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ##### ###############0123456789######';

const CA_NAMES = [
  'Level 1 transponder',
  'Reserved',
  'Reserved',
  'Reserved',
  'Level 2+, able to set on-ground',
  'Level 2+, airborne',
  'Level 2+, airborne or on ground',
  'Alert, SPI or airborne',
];

const CF_NAMES = [
  'ADS-B from non-transponder (ICAO)',
  'ADS-B from non-transponder (other address)',
  'TIS-B fine format',
  'TIS-B coarse format',
  'TIS-B management',
  'TIS-B relay (other address)',
  'ADS-R rebroadcast',
  'Reserved',
];

const FS_NAMES = [
  'No alert, no SPI, airborne',
  'No alert, no SPI, on ground',
  'Alert, no SPI, airborne',
  'Alert, no SPI, on ground',
  'Alert and SPI',
  'No alert, SPI',
  'Reserved',
  'Not assigned',
];

const SS_NAMES = ['No condition', 'Permanent alert', 'Temporary alert', 'SPI'];

const EMERG_NAMES = [
  'No emergency',
  'General emergency',
  'Lifeguard or medical',
  'Minimum fuel',
  'No communications',
  'Unlawful interference',
  'Downed aircraft',
  'Reserved',
];

const EC_NAMES = {
  2: ['No category info', 'Surface emergency vehicle', 'Surface service vehicle', 'Point obstacle', 'Cluster obstacle', 'Line obstacle', 'Reserved', 'Reserved'],
  3: ['No category info', 'Glider or sailplane', 'Lighter than air', 'Parachutist', 'Ultralight or hang-glider', 'Reserved', 'Unmanned aerial vehicle', 'Space vehicle'],
  4: ['No category info', 'Light (< 15,500 lb)', 'Small (15,500 to 75,000 lb)', 'Large (75,000 to 300,000 lb)', 'High vortex large', 'Heavy (> 300,000 lb)', 'High performance', 'Rotorcraft'],
};

const DF_NAMES = {
  0: 'Short air-to-air surveillance (ACAS)',
  4: 'Surveillance altitude reply',
  5: 'Surveillance identity reply',
  11: 'All-call reply',
  16: 'Long air-to-air surveillance (ACAS)',
  17: 'Extended squitter (ADS-B)',
  18: 'Extended squitter (non-transponder)',
  20: 'Comm-B altitude reply',
  21: 'Comm-B identity reply',
};

const mod = (x, y) => x - y * Math.floor(x / y);
const hex6 = (n) => (n >>> 0).toString(16).padStart(6, '0');

// 24-bit Mode S CRC remainder over a 7- or 14-byte frame.
// Returns 0 for a valid DF17/18 (or DF11 with II 0), the ICAO address for DF0/4/5/16/20/21,
// or the parity bytes to write when the last 3 bytes are zeroed (or set to the address for AP).
export function parity(bytes) {
  const n = bytes.length - 3;
  if (n < 0) return 0;
  let crc = 0;
  for (let i = 0; i < n; i++) {
    crc ^= bytes[i] << 16;
    for (let b = 0; b < 8; b++) crc = ((crc << 1) ^ (crc & 0x800000 ? POLY : 0)) & 0xffffff;
  }
  return (crc ^ ((bytes[n] << 16) | (bytes[n + 1] << 8) | bytes[n + 2])) >>> 0;
}

// Unsigned integer from 1-based inclusive bit positions (width <= 32).
function bits(bytes, from, to) {
  let v = 0;
  for (let i = from - 1; i < to; i++) v = v * 2 + ((bytes[i >> 3] >> (7 - (i & 7))) & 1);
  return v;
}

// Raw field value: integer up to 32 bits, lowercase hex string above 32 bits.
function rawBits(bytes, from, to) {
  const len = to - from + 1;
  if (len <= 32) return bits(bytes, from, to);
  let v = 0n;
  for (let i = from - 1; i < to; i++) v = (v << 1n) | BigInt((bytes[i >> 3] >> (7 - (i & 7))) & 1);
  return v.toString(16).padStart(Math.ceil(len / 4), '0');
}

function grayToBin(g, width) {
  let b = 0;
  for (let i = width - 1; i >= 0; i--) b = (b << 1) | (((b & 1) ^ ((g >> i) & 1)));
  return b;
}

// 12-bit Mode S altitude (C1 A1 C2 A2 C4 A4 B1 Q B2 D2 B4 D4).
function decodeAlt12(ac) {
  if (ac === 0) return null;
  if (ac & 0x010) { // Q = 1: 25 ft steps
    const n = ((ac & 0xfe0) >> 1) | (ac & 0x00f);
    return n * 25 - 1000;
  }
  return decodeGillham(ac);
}

// 13-bit Mode S altitude (C1 A1 C2 A2 C4 A4 M B1 Q B2 D2 B4 D4).
function decodeAlt13(ac) {
  if (ac === 0) return null;
  if (ac & 0x040) return null; // M = 1: metric altitude
  if (ac & 0x010) { // Q = 1: 25 ft steps
    const n = ((ac & 0x1f80) >> 2) | ((ac & 0x0020) >> 1) | (ac & 0x000f);
    return n * 25 - 1000;
  }
  return decodeGillham(((ac & 0x1f80) >> 1) | (ac & 0x003f));
}

// 12-bit Gillham (Gray-coded 100 ft steps, used above 50,175 ft and by older transponders).
function decodeGillham(ac12) {
  const c1 = (ac12 >> 11) & 1, a1 = (ac12 >> 10) & 1, c2 = (ac12 >> 9) & 1, a2 = (ac12 >> 8) & 1;
  const c4 = (ac12 >> 7) & 1, a4 = (ac12 >> 6) & 1, b1 = (ac12 >> 5) & 1;
  const b2 = (ac12 >> 3) & 1, d2 = (ac12 >> 2) & 1, b4 = (ac12 >> 1) & 1, d4 = ac12 & 1;
  const five = grayToBin((d2 << 7) | (d4 << 6) | (a1 << 5) | (a2 << 4) | (a4 << 3) | (b1 << 2) | (b2 << 1) | b4, 8);
  let one = grayToBin((c1 << 2) | (c2 << 1) | c4, 3);
  if (one === 0 || one === 5 || one === 6) return null;
  if (one === 7) one = 5;
  if (five & 1) one = 6 - one;
  const ft = (five * 5 + one - 13) * 100;
  return ft >= -1200 ? ft : null;
}

// 13-bit Mode A identity (squawk): C1 A1 C2 A2 C4 A4 0 B1 D1 B2 D2 B4 D4 -> four octal digits.
function decodeSquawk(id) {
  const a = (((id >> 7) & 1) << 2) | (((id >> 9) & 1) << 1) | ((id >> 11) & 1);
  const b = (((id >> 1) & 1) << 2) | (((id >> 3) & 1) << 1) | ((id >> 5) & 1);
  const c = (((id >> 8) & 1) << 2) | (((id >> 10) & 1) << 1) | ((id >> 12) & 1);
  const d = ((id & 1) << 2) | (((id >> 2) & 1) << 1) | ((id >> 4) & 1);
  return `${a}${b}${c}${d}`;
}

// Surface movement field (TC 5..8, 7 bits) to ground speed in knots, or null when unavailable.
function decodeMovement(mov) {
  if (mov === 0 || mov > 124) return null;
  if (mov === 1) return 0;
  if (mov <= 8) return 0.125 + (mov - 2) * 0.125;
  if (mov <= 12) return 1 + (mov - 9) * 0.25;
  if (mov <= 38) return 2 + (mov - 13) * 0.5;
  if (mov <= 93) return 15 + (mov - 39);
  if (mov <= 108) return 70 + (mov - 94) * 2;
  if (mov <= 123) return 100 + (mov - 109) * 5;
  return 175;
}

function decodeCallsign(bytes) {
  let out = '';
  for (let i = 0; i < 8; i++) {
    const code = bits(bytes, 41 + i * 6, 46 + i * 6);
    const ch = CALLSIGN_CHARS[code];
    if (ch && ch !== '#') out += ch;
  }
  return out.trim() || null;
}

const fmtInt = (n) => Math.round(n).toLocaleString('en-US');

// Decode a hex Mode S frame (14 or 28 hex characters). Returns null on invalid input.
export function decode(input) {
  if (typeof input !== 'string') return null;
  const clean = input.trim();
  if (!/^(?:[0-9a-fA-F]{14}|[0-9a-fA-F]{28})$/.test(clean)) return null;
  const hex = clean.toLowerCase();
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);

  const long = bytes.length === 14;
  const df = bits(bytes, 1, 5);
  if (long !== (df >= 16)) return null;

  const fields = [];
  const add = (key, name, group, from, to, value, unit, says) => {
    fields.push({ key, name, group, from, to, raw: rawBits(bytes, from, to), value, unit, says });
  };

  add('df', 'Downlink format', 'format', 1, 5, DF_NAMES[df] ?? `Format ${df}`, null,
    'Identifies the Mode S message format and whether it is 56 or 112 bits long.');

  const rem = parity(bytes);
  let icao = null, parityState = 'bad', kind = 'other', tc = null;
  let position = null, callsign = null, velocity = null, altFt = null, squawk = null, says = '';

  if (df === 17 || df === 18) {
    if (df === 17) {
      const ca = bits(bytes, 6, 8);
      add('ca', 'Capability', 'format', 6, 8, CA_NAMES[ca], null, 'Reports what the transponder can do and whether the aircraft is airborne or on the ground.');
    } else {
      const cf = bits(bytes, 6, 8);
      add('cf', 'Control field', 'format', 6, 8, CF_NAMES[cf], null, 'Says what kind of non-transponder broadcast this is, such as TIS-B or ADS-R.');
    }
    icao = hex6(bits(bytes, 9, 32));
    add('icao', 'Aircraft address', 'address', 9, 32, icao, null, 'The 24-bit ICAO address assigned to this airframe.');

    const cf = df === 18 ? bits(bytes, 6, 8) : 0;
    const isAdsbMe = df === 17 || cf === 0 || cf === 1 || cf === 2 || cf === 5 || cf === 6;

    if (!isAdsbMe) {
      add('payload', 'Payload', 'payload', 33, 88, null, null, 'This extended squitter control format could not be decoded.');
      says = `Extended squitter (CF ${cf}) from ${icao}`;
    } else {
      tc = bits(bytes, 33, 37);
      if (tc >= 1 && tc <= 4) {
        kind = 'identity';
        const ec = bits(bytes, 38, 40);
        callsign = decodeCallsign(bytes);
        add('tc', 'Type code', 'payload', 33, 37, 'Aircraft identity', null, 'Marks this ADS-B payload as a flight callsign and aircraft category.');
        add('ec', 'Emitter category', 'payload', 38, 40, EC_NAMES[tc]?.[ec] ?? `Category ${ec}`, null, 'Broad size or vehicle class of the aircraft.');
        add('callsign', 'Callsign', 'payload', 41, 88, callsign, null, 'Eight 6-bit characters giving the flight number or registration.');
        says = callsign ? `Identity: ${callsign}` : `Identity message from ${icao}`;
      } else if (tc >= 5 && tc <= 8) {
        kind = 'surface';
        const mov = bits(bytes, 38, 44), s = bits(bytes, 45, 45), trkRaw = bits(bytes, 46, 52);
        const t = bits(bytes, 53, 53), f = bits(bytes, 54, 54);
        const lat = bits(bytes, 55, 71), lon = bits(bytes, 72, 88);
        const gs = decodeMovement(mov);
        const track = s ? Math.round((trkRaw * 360 / 128) * 10) / 10 : null;
        position = { odd: f === 1, lat, lon, altFt: null, surface: true };
        add('tc', 'Type code', 'payload', 33, 37, 'Surface position', null, 'Marks this ADS-B payload as a position on the ground.');
        add('mov', 'Movement', 'payload', 38, 44, gs, gs != null ? 'kt' : null, 'Ground speed while taxiing or rolling on a runway.');
        add('s', 'Track status', 'payload', 45, 45, s ? 'Valid' : 'Unavailable', null, 'Says whether the ground track field carries a valid heading.');
        add('trk', 'Ground track', 'payload', 46, 52, track, track != null ? 'deg' : null, 'Direction of travel on the ground, clockwise from true north.');
        add('t', 'Time sync', 'payload', 53, 53, t ? 'UTC synced' : 'Not synced', null, 'Indicates whether the position timestamp is aligned to UTC.');
        add('f', 'CPR format', 'payload', 54, 54, f ? 'Odd' : 'Even', null, 'Selects which of the two alternating CPR coordinate grids was used.');
        add('lat', 'CPR latitude', 'payload', 55, 71, lat, null, 'Compact 17-bit latitude fraction within a surface grid zone.');
        add('lon', 'CPR longitude', 'payload', 72, 88, lon, null, 'Compact 17-bit longitude fraction within a surface grid zone.');
        says = `Surface position (${f ? 'odd' : 'even'})${gs != null ? `, ${gs} kt` : ''}`;
      } else if ((tc >= 9 && tc <= 18) || (tc >= 20 && tc <= 22)) {
        kind = 'position';
        const gnss = tc >= 20;
        const ss = bits(bytes, 38, 39), saf = bits(bytes, 40, 40), altRaw = bits(bytes, 41, 52);
        const t = bits(bytes, 53, 53), f = bits(bytes, 54, 54);
        const lat = bits(bytes, 55, 71), lon = bits(bytes, 72, 88);
        altFt = decodeAlt12(altRaw);
        position = { odd: f === 1, lat, lon, altFt, surface: false };
        add('tc', 'Type code', 'payload', 33, 37, gnss ? 'Airborne position (GNSS)' : 'Airborne position', null,
          gnss ? 'Marks this ADS-B payload as an airborne position with satellite altitude.' : 'Marks this ADS-B payload as an airborne position with barometric altitude.');
        add('ss', 'Surveillance status', 'payload', 38, 39, SS_NAMES[ss], null, 'Flags an alert or special position identification.');
        add('saf', 'Single antenna', 'payload', 40, 40, saf ? 'Single antenna' : 'Dual antenna', null, 'Indicates antenna configuration or NIC supplement.');
        add('alt', 'Altitude', 'payload', 41, 52, altFt, altFt != null ? 'ft' : null,
          altFt != null ? (gnss ? 'Height above the WGS84 ellipsoid from satellite navigation.' : 'Pressure altitude referenced to standard sea level pressure.')
            : 'Altitude field is empty or could not be decoded.');
        add('t', 'Time sync', 'payload', 53, 53, t ? 'UTC synced' : 'Not synced', null, 'Indicates whether the position timestamp is aligned to UTC.');
        add('f', 'CPR format', 'payload', 54, 54, f ? 'Odd' : 'Even', null, 'Selects which of the two alternating CPR coordinate grids was used.');
        add('lat', 'CPR latitude', 'payload', 55, 71, lat, null, 'Compact 17-bit latitude fraction on a grid that repeats every 6 degrees.');
        add('lon', 'CPR longitude', 'payload', 72, 88, lon, null, 'Compact 17-bit longitude fraction on a grid whose width depends on latitude.');
        says = `Airborne position (${f ? 'odd' : 'even'})${altFt != null ? ` at ${fmtInt(altFt)} ft` : ''}`;
      } else if (tc === 19) {
        kind = 'velocity';
        const st = bits(bytes, 38, 40);
        add('tc', 'Type code', 'payload', 33, 37, 'Airborne velocity', null, 'Marks this ADS-B payload as speed, heading and climb rate.');
        if (st >= 1 && st <= 4) {
          const ic = bits(bytes, 41, 41), ifr = bits(bytes, 42, 42), nuc = bits(bytes, 43, 45);
          const mult = st === 2 || st === 4 ? 4 : 1;
          const stName = st <= 2 ? (st === 2 ? 'Ground speed (supersonic)' : 'Ground speed') : (st === 4 ? 'Airspeed (supersonic)' : 'Airspeed');
          add('st', 'Subtype', 'payload', 38, 40, stName, null, 'Chooses ground velocity or airspeed and normal or supersonic scale.');
          add('ic', 'Intent change', 'payload', 41, 41, ic ? 'Changed' : 'No change', null, 'Indicates a recent change in target altitude or heading.');
          add('ifr', 'IFR capability', 'payload', 42, 42, ifr ? 'ADS-B Class A1+' : 'None or reserved', null, 'Transponder IFR capability flag, reserved in newer versions.');
          add('nuc', 'Velocity accuracy', 'payload', 43, 45, nuc, null, 'Navigation accuracy category for the reported velocity.');

          let gs = null, track = null, airspeed = null, airspeedType = null, heading = null;
          if (st <= 2) {
            const dew = bits(bytes, 46, 46), vew = bits(bytes, 47, 56);
            const dns = bits(bytes, 57, 57), vns = bits(bytes, 58, 67);
            const vx = vew > 0 ? (dew ? -1 : 1) * (vew - 1) * mult : null;
            const vy = vns > 0 ? (dns ? -1 : 1) * (vns - 1) * mult : null;
            if (vx != null && vy != null) {
              gs = Math.round(Math.hypot(vx, vy) * 100) / 100;
              track = Math.round(((Math.atan2(vx, vy) * 180 / Math.PI) + 360) % 360 * 100) / 100;
            }
            add('dew', 'East-west direction', 'payload', 46, 46, dew ? 'West' : 'East', null, 'Sign of the east-west component of ground speed.');
            add('vew', 'East-west speed', 'payload', 47, 56, vx != null ? Math.abs(vx) : null, vx != null ? 'kt' : null, 'Magnitude of velocity along the east-west axis.');
            add('dns', 'North-south direction', 'payload', 57, 57, dns ? 'South' : 'North', null, 'Sign of the north-south component of ground speed.');
            add('vns', 'North-south speed', 'payload', 58, 67, vy != null ? Math.abs(vy) : null, vy != null ? 'kt' : null, 'Magnitude of velocity along the north-south axis.');
          } else {
            const sh = bits(bytes, 46, 46), hdgRaw = bits(bytes, 47, 56);
            const asType = bits(bytes, 57, 57), asRaw = bits(bytes, 58, 67);
            heading = sh ? Math.round((hdgRaw * 360 / 1024) * 100) / 100 : null;
            airspeedType = asType ? 'TAS' : 'IAS';
            airspeed = asRaw > 0 ? (asRaw - 1) * mult : null;
            add('sh', 'Heading status', 'payload', 46, 46, sh ? 'Available' : 'Unavailable', null, 'Says whether magnetic heading is present.');
            add('hdg', 'Magnetic heading', 'payload', 47, 56, heading, heading != null ? 'deg' : null, 'Direction the aircraft nose points relative to magnetic north.');
            add('asType', 'Airspeed type', 'payload', 57, 57, airspeedType, null, 'Distinguishes indicated airspeed from true airspeed.');
            add('as', 'Airspeed', 'payload', 58, 67, airspeed, airspeed != null ? 'kt' : null, 'Speed of the aircraft through the surrounding air.');
          }

          const vrSrc = bits(bytes, 68, 68), vrSign = bits(bytes, 69, 69), vrRaw = bits(bytes, 70, 78);
          const vs = vrRaw > 0 ? (vrSign ? -1 : 1) * (vrRaw - 1) * 64 : null;
          const vsSource = vrSrc ? 'baro' : 'gnss';
          const diffSign = bits(bytes, 81, 81), diffRaw = bits(bytes, 82, 88);
          const diffFt = diffRaw > 0 ? (diffSign ? -1 : 1) * (diffRaw - 1) * 25 : null;

          add('vrSrc', 'Vertical rate source', 'payload', 68, 68, vrSrc ? 'Barometric' : 'GNSS', null, 'Whether climb or descent rate comes from air pressure or satellites.');
          add('vrSign', 'Vertical direction', 'payload', 69, 69, vrSign ? 'Down' : 'Up', null, 'Whether the aircraft is climbing or descending.');
          add('vr', 'Vertical rate', 'payload', 70, 78, vs, vs != null ? 'fpm' : null, 'Rate of climb or descent in steps of 64 feet per minute.');
          add('res', 'Reserved', 'payload', 79, 80, null, null, 'Reserved bits not used by current ADS-B versions.');
          add('diffSign', 'GNSS difference sign', 'payload', 81, 81, diffSign ? 'Below baro' : 'Above baro', null, 'Whether GNSS altitude sits above or below barometric altitude.');
          add('diff', 'GNSS-baro difference', 'payload', 82, 88, diffFt, diffFt != null ? 'ft' : null, 'Difference between satellite height and pressure altitude.');

          velocity = { subtype: st, gs, track, vs, airspeed, airspeedType, heading, vsSource };
          if (gs != null) {
            says = `Velocity: ${Math.round(gs)} kt, track ${Math.round(track)} deg${vs != null && vs !== 0 ? `, ${vs > 0 ? '+' : ''}${vs} fpm` : ''}`;
          } else if (airspeed != null) {
            says = `Airspeed: ${airspeed} kt ${airspeedType}${heading != null ? `, heading ${Math.round(heading)} deg` : ''}${vs != null && vs !== 0 ? `, ${vs > 0 ? '+' : ''}${vs} fpm` : ''}`;
          } else {
            says = 'Airborne velocity message';
          }
        } else {
          add('payload', 'Velocity payload', 'payload', 38, 88, null, null, 'This velocity subtype could not be decoded.');
          says = `Airborne velocity (subtype ${st})`;
        }
      } else if (tc === 28) {
        kind = 'status';
        const st = bits(bytes, 38, 40);
        add('tc', 'Type code', 'payload', 33, 37, 'Aircraft status', null, 'Reports emergency status, squawk or TCAS resolution advisories.');
        add('st', 'Subtype', 'payload', 38, 40, st === 1 ? 'Emergency or priority' : st === 2 ? 'TCAS RA' : `Subtype ${st}`, null, 'Selects which kind of aircraft status is carried.');
        if (st === 1) {
          const emerg = bits(bytes, 41, 43), sqRaw = bits(bytes, 44, 56);
          squawk = sqRaw ? decodeSquawk(sqRaw) : null;
          add('emerg', 'Emergency state', 'payload', 41, 43, EMERG_NAMES[emerg], null, 'Emergency or priority condition selected by the crew.');
          add('squawk', 'Squawk', 'payload', 44, 56, squawk, null, 'Four-digit octal transponder code assigned by air traffic control.');
          add('res', 'Reserved', 'payload', 57, 88, null, null, 'Reserved bits in an aircraft status message.');
          says = `Status: ${EMERG_NAMES[emerg]}${squawk ? `, squawk ${squawk}` : ''}`;
        } else {
          add('payload', 'Status payload', 'payload', 41, 88, null, null, 'This aircraft status payload could not be decoded.');
          says = 'Aircraft status message';
        }
      } else if (tc === 29) {
        kind = 'status';
        add('tc', 'Type code', 'payload', 33, 37, 'Target state and status', null, 'Reports the altitude, heading and modes selected in the autopilot.');
        add('payload', 'Target state payload', 'payload', 38, 88, null, null, 'Target state and status details are not decoded here.');
        says = 'Target state and status';
      } else if (tc === 31) {
        kind = 'status';
        const st = bits(bytes, 38, 40);
        add('tc', 'Type code', 'payload', 33, 37, 'Operational status', null, 'Reports ADS-B version, accuracy and airborne or surface capabilities.');
        add('st', 'Subtype', 'payload', 38, 40, st === 0 ? 'Airborne' : st === 1 ? 'Surface' : `Subtype ${st}`, null, 'Whether the operational status is for airborne or surface mode.');
        add('payload', 'Status payload', 'payload', 41, 88, null, null, 'Operational status capability bits are not decoded here.');
        says = `Operational status (${st === 0 ? 'airborne' : st === 1 ? 'surface' : `subtype ${st}`})`;
      } else {
        add('tc', 'Type code', 'payload', 33, 37, `Type ${tc}`, null, 'Identifies the kind of ADS-B payload carried in this frame.');
        add('payload', 'Payload', 'payload', 38, 88, null, null, 'This ADS-B payload type could not be decoded.');
        says = `ADS-B type ${tc} from ${icao}`;
      }
    }

    parityState = rem === 0 ? 'ok' : 'bad';
    add('pi', 'Parity check', 'parity', 89, 112, parityState === 'ok' ? 'Valid' : 'Mismatch', null,
      parityState === 'ok' ? '24-bit CRC matches the frame, confirming no bits were corrupted.' : '24-bit CRC does not match the frame bytes.');
  } else if (df === 11) {
    kind = 'all-call';
    const ca = bits(bytes, 6, 8);
    icao = hex6(bits(bytes, 9, 32));
    add('ca', 'Capability', 'format', 6, 8, CA_NAMES[ca], null, 'Reports what the transponder can do and whether the aircraft is airborne or on the ground.');
    add('icao', 'Aircraft address', 'address', 9, 32, icao, null, 'The 24-bit ICAO address assigned to this airframe.');
    // DF11 overlays a 7-bit interrogator code (0..79) onto the low bits of the 24-bit CRC.
    parityState = rem < 80 ? 'ok' : 'bad';
    add('pi', 'Parity and interrogator', 'parity', 33, 56,
      rem === 0 ? 'Valid (squitter)' : rem < 80 ? `Valid (IC ${rem})` : 'Mismatch', null,
      rem === 0 ? '24-bit CRC matches with interrogator ID 0 (spontaneous acquisition squitter).'
        : rem < 80 ? 'Upper 17 CRC bits match and the low 7 bits identify the interrogating radar.'
          : '24-bit parity check does not match a valid interrogator code.');
    says = `All-call reply from ${icao}`;
  } else if (df === 0 || df === 16) {
    kind = 'altitude';
    const vs = bits(bytes, 6, 6), sl = bits(bytes, 9, 11), ri = bits(bytes, 14, 17), ac = bits(bytes, 20, 32);
    altFt = decodeAlt13(ac);
    add('vs', 'Vertical status', 'payload', 6, 6, vs ? 'On ground' : 'Airborne', null, 'Says whether the aircraft is airborne or on the ground.');
    if (df === 0) {
      const cc = bits(bytes, 7, 7);
      add('cc', 'Cross-link capability', 'payload', 7, 7, cc ? 'Supported' : 'Not supported', null, 'Indicates support for cross-link capability.');
      add('res', 'Reserved', 'payload', 8, 8, null, null, 'Reserved bit in a short air-to-air reply.');
    } else {
      add('res', 'Reserved', 'payload', 7, 8, null, null, 'Reserved bits in a long air-to-air reply.');
    }
    add('sl', 'Sensitivity level', 'payload', 9, 11, sl, null, 'Current ACAS collision avoidance sensitivity level.');
    add('res2', 'Reserved', 'payload', 12, 13, null, null, 'Reserved bits in an air-to-air reply.');
    add('ri', 'Reply information', 'payload', 14, 17, ri, null, 'Air-to-air reply status and maximum airspeed band.');
    add('res3', 'Reserved', 'payload', 18, 19, null, null, 'Reserved bits in an air-to-air reply.');
    add('alt', 'Altitude', 'payload', 20, 32, altFt, altFt != null ? 'ft' : null,
      altFt != null ? 'Barometric pressure altitude reported in the ACAS reply.' : 'Altitude field is empty or uses metric encoding.');
    if (df === 16) {
      add('mv', 'ACAS message', 'payload', 33, 88, null, null, 'Long air-to-air coordination payload could not be decoded.');
    }
    icao = hex6(rem);
    parityState = 'address';
    add('ap', 'Address and parity', 'parity', long ? 89 : 33, long ? 112 : 56, icao, null,
      'Aircraft address mixed into the 24-bit parity; recovered by XOR but cannot be verified alone.');
    says = altFt != null ? `Air-to-air altitude reply: ${fmtInt(altFt)} ft` : 'Air-to-air altitude reply';
  } else if (df === 4 || df === 5 || df === 20 || df === 21) {
    const isAlt = df === 4 || df === 20;
    kind = isAlt ? 'altitude' : 'squawk';
    const fs = bits(bytes, 6, 8), dr = bits(bytes, 9, 13), um = bits(bytes, 14, 19), code = bits(bytes, 20, 32);
    add('fs', 'Flight status', 'payload', 6, 8, FS_NAMES[fs], null, 'Alert, SPI and airborne or ground status of the aircraft.');
    add('dr', 'Downlink request', 'payload', 9, 13, dr, null, 'Signals whether the transponder has queued Comm-B data for the radar.');
    add('um', 'Utility message', 'payload', 14, 19, um, null, 'Identifies the radar interrogator and message status.');
    if (isAlt) {
      altFt = decodeAlt13(code);
      add('alt', 'Altitude', 'payload', 20, 32, altFt, altFt != null ? 'ft' : null,
        altFt != null ? 'Barometric pressure altitude reported in response to radar.' : 'Altitude field is empty or uses metric encoding.');
    } else {
      squawk = decodeSquawk(code);
      add('squawk', 'Squawk', 'payload', 20, 32, squawk, null, 'Four-digit octal transponder code assigned by air traffic control.');
    }
    if (long) {
      add('mb', 'Comm-B payload', 'payload', 33, 88, null, null, 'Comm-B register payload could not be decoded.');
    }
    icao = hex6(rem);
    parityState = 'address';
    add('ap', 'Address and parity', 'parity', long ? 89 : 33, long ? 112 : 56, icao, null,
      'Aircraft address mixed into the 24-bit parity; recovered by XOR but cannot be verified alone.');
    says = isAlt
      ? (altFt != null ? `Altitude reply: ${fmtInt(altFt)} ft` : 'Altitude reply')
      : `Squawk reply: ${squawk}`;
  } else {
    const pEnd = long ? 88 : 32;
    add('payload', 'Payload', 'payload', 6, pEnd, null, null, 'This Mode S message format could not be decoded.');
    add('pi', 'Parity', 'parity', pEnd + 1, long ? 112 : 56, null, null, 'Trailing 24-bit parity or address-parity field.');
    says = `Mode S format ${df}`;
  }

  return { hex, df, long, icao, parity: parityState, kind, tc, fields, says, position, callsign, velocity, altFt, squawk };
}

// Number of CPR longitude zones at latitude `lat` (1 near the poles, 59 near the equator).
export function nl(lat) {
  if (Math.abs(lat) >= 87) return 1;
  if (Math.abs(lat) < 1e-6) return 59;
  const a = 1 - Math.cos(Math.PI / (2 * NZ));
  const b = Math.cos(lat * Math.PI / 180) ** 2;
  const c = 1 - a / b;
  if (c <= -1) return 1;
  return Math.min(59, Math.floor((2 * Math.PI) / Math.acos(c)));
}

// Globally unambiguous airborne CPR solution from an even and an odd `position` record.
// latestOdd: true when the odd frame arrived after the even frame.
// Returns null when inputs are invalid or the two frames straddle a longitude zone boundary.
export function solvePair(even, odd, latestOdd) {
  if (!even || !odd || even.odd !== false || odd.odd !== true || even.surface || odd.surface) return null;
  const cprLatEven = even.lat / CPR_MAX, cprLonEven = even.lon / CPR_MAX;
  const cprLatOdd = odd.lat / CPR_MAX, cprLonOdd = odd.lon / CPR_MAX;

  const j = Math.floor(59 * cprLatEven - 60 * cprLatOdd + 0.5);
  let latEven = D_LAT_EVEN * (mod(j, 60) + cprLatEven);
  if (latEven >= 270) latEven -= 360;
  let latOdd = D_LAT_ODD * (mod(j, 59) + cprLatOdd);
  if (latOdd >= 270) latOdd -= 360;
  if (Math.abs(latEven) > 90 || Math.abs(latOdd) > 90) return null;

  const zonesEven = nl(latEven), zonesOdd = nl(latOdd);
  if (zonesEven !== zonesOdd) return null;

  const lat = latestOdd ? latOdd : latEven;
  const ni = Math.max(zonesEven - (latestOdd ? 1 : 0), 1);
  const dLon = 360 / ni;
  const m = Math.floor(cprLonEven * (zonesEven - 1) - cprLonOdd * zonesEven + 0.5);
  let lon = dLon * (mod(m, ni) + (latestOdd ? cprLonOdd : cprLonEven));
  if (lon >= 180) lon -= 360;

  return { lat, lon, j, latEven, latOdd, zonesEven, zonesOdd, m, ni };
}

// Locally unambiguous CPR solution from one `position` and a known nearby reference { lat, lon }.
// Valid within 180 nm for airborne positions and 45 nm for surface positions.
export function solveNear(position, ref) {
  if (!position || !ref || !Number.isFinite(ref.lat) || !Number.isFinite(ref.lon)) return null;
  const scale = position.surface ? 90 : 360;
  const dLat = scale / (position.odd ? 59 : 60);
  const cprLat = position.lat / CPR_MAX, cprLon = position.lon / CPR_MAX;

  const j = Math.floor(ref.lat / dLat) + Math.floor(0.5 + mod(ref.lat, dLat) / dLat - cprLat);
  const lat = dLat * (j + cprLat);
  if (Math.abs(lat) > 90) return null;

  const ni = Math.max(nl(lat) - (position.odd ? 1 : 0), 1);
  const dLon = scale / ni;
  const m = Math.floor(ref.lon / dLon) + Math.floor(0.5 + mod(ref.lon, dLon) / dLon - cprLon);
  const lon = mod(dLon * (m + cprLon) + 180, 360) - 180;

  return { lat, lon, j, m, ni };
}
