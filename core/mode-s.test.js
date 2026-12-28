import { describe, expect, test } from 'bun:test';
import { decode, nl, PAIR_MS, parity, solveNear, solvePair } from './mode-s.js';

const hexToBytes = (h) => Uint8Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));

// Every bit 1..N must be covered once in order, with valid group and raw type, and no em-dashes.
function checkFields(d) {
  const total = d.long ? 112 : 56;
  expect(d.fields.length).toBeGreaterThan(0);
  expect(d.fields[0].from).toBe(1);
  expect(d.fields[d.fields.length - 1].to).toBe(total);
  expect(d.says).not.toMatch(/\u2014/);
  for (let i = 0; i < d.fields.length; i++) {
    const f = d.fields[i];
    if (i > 0) expect(f.from).toBe(d.fields[i - 1].to + 1);
    expect(f.to).toBeGreaterThanOrEqual(f.from);
    expect(['format', 'address', 'payload', 'parity']).toContain(f.group);
    const width = f.to - f.from + 1;
    if (width <= 32) expect(typeof f.raw).toBe('number');
    else expect(typeof f.raw).toBe('string');
    expect(f.name).not.toMatch(/\u2014/);
    expect(f.says).not.toMatch(/\u2014/);
  }
}

describe('mode-s.org worked examples (The 1090 Megahertz Riddle)', () => {
  test('identity: 8D4840D6202CC371C32CE0576098 -> KLM1023', () => {
    const hex = '8D4840D6202CC371C32CE0576098';
    expect(parity(hexToBytes(hex))).toBe(0);
    const d = decode(hex);
    checkFields(d);
    expect(d.df).toBe(17);
    expect(d.long).toBe(true);
    expect(d.icao).toBe('4840d6');
    expect(d.parity).toBe('ok');
    expect(d.kind).toBe('identity');
    expect(d.tc).toBe(4);
    expect(d.callsign).toBe('KLM1023');
    expect(d.position).toBeNull();
    expect(d.velocity).toBeNull();
    expect(d.altFt).toBeNull();
    expect(d.squawk).toBeNull();
  });

  test('airborne position pair: 8D40621D58C382D690C8AC2863A7 & 8D40621D58C386435CC412692AD6 -> 52.2572, 3.91937, 38000 ft', () => {
    const evenHex = '8D40621D58C382D690C8AC2863A7';
    const oddHex = '8D40621D58C386435CC412692AD6';
    expect(parity(hexToBytes(evenHex))).toBe(0);
    expect(parity(hexToBytes(oddHex))).toBe(0);

    const even = decode(evenHex);
    const odd = decode(oddHex);
    checkFields(even);
    checkFields(odd);

    expect(even.icao).toBe('40621d');
    expect(even.parity).toBe('ok');
    expect(even.kind).toBe('position');
    expect(even.tc).toBe(11);
    expect(even.altFt).toBe(38000);
    expect(even.position).toEqual({ odd: false, lat: 93000, lon: 51372, altFt: 38000, surface: false });

    expect(odd.icao).toBe('40621d');
    expect(odd.parity).toBe('ok');
    expect(odd.kind).toBe('position');
    expect(odd.altFt).toBe(38000);
    expect(odd.position).toEqual({ odd: true, lat: 74158, lon: 50194, altFt: 38000, surface: false });

    // Even frame newer (mode-s.org worked example)
    const solved = solvePair(even.position, odd.position, false);
    expect(solved).not.toBeNull();
    expect(solved.j).toBe(8);
    expect(solved.zonesEven).toBe(36);
    expect(solved.zonesOdd).toBe(36);
    expect(solved.m).toBe(0);
    expect(solved.ni).toBe(36);
    expect(solved.lat).toBeCloseTo(52.2572, 4);
    expect(solved.lon).toBeCloseTo(3.91937, 4);

    // Local decode near Amsterdam / Schiphol (52.31, 4.76)
    const nearEven = solveNear(even.position, { lat: 52.31, lon: 4.76 });
    expect(nearEven.lat).toBeCloseTo(52.2572, 4);
    expect(nearEven.lon).toBeCloseTo(3.91937, 4);
    const nearOdd = solveNear(odd.position, { lat: 52.31, lon: 4.76 });
    expect(nearOdd.lat).toBeCloseTo(52.2658, 4);
    expect(nearOdd.lon).toBeCloseTo(3.9389, 4);
  });

  test('airborne velocity (ground speed, subtype 1): 8D485020994409940838175B284F', () => {
    const hex = '8D485020994409940838175B284F';
    expect(parity(hexToBytes(hex))).toBe(0);
    const d = decode(hex);
    checkFields(d);
    expect(d.icao).toBe('485020');
    expect(d.parity).toBe('ok');
    expect(d.kind).toBe('velocity');
    expect(d.tc).toBe(19);
    expect(d.velocity.subtype).toBe(1);
    expect(d.velocity.gs).toBeCloseTo(159.2, 1);
    expect(d.velocity.track).toBeCloseTo(182.88, 1);
    expect(d.velocity.vs).toBe(-832);
    expect(d.velocity.vsSource).toBe('gnss');
    const diff = d.fields.find((f) => f.key === 'diff');
    expect(diff.value).toBe(550);
  });

  test('airborne velocity (airspeed, subtype 3): 8DA05F219B06B6AF189400CBC33F', () => {
    const hex = '8DA05F219B06B6AF189400CBC33F';
    expect(parity(hexToBytes(hex))).toBe(0);
    const d = decode(hex);
    checkFields(d);
    expect(d.icao).toBe('a05f21');
    expect(d.parity).toBe('ok');
    expect(d.kind).toBe('velocity');
    expect(d.tc).toBe(19);
    expect(d.velocity.subtype).toBe(3);
    expect(d.velocity.gs).toBeNull();
    expect(d.velocity.track).toBeNull();
    expect(d.velocity.airspeed).toBe(375);
    expect(d.velocity.airspeedType).toBe('TAS');
    expect(d.velocity.heading).toBeCloseTo(243.98, 1);
    expect(d.velocity.vs).toBe(-2304);
    expect(d.velocity.vsSource).toBe('baro');
  });

  test('surface position (TC 7): 8C4841753A9A153237AEF0F275BE', () => {
    // From mode-s.org surface position example (odd frame near Amsterdam Schiphol)
    const hex = '8C4841753A9A153237AEF0F275BE';
    expect(parity(hexToBytes(hex))).toBe(0);
    const d = decode(hex);
    checkFields(d);
    expect(d.icao).toBe('484175');
    expect(d.parity).toBe('ok');
    expect(d.kind).toBe('surface');
    expect(d.tc).toBe(7);
    expect(d.position.surface).toBe(true);
    expect(d.position.odd).toBe(true);
    expect(d.fields.find((f) => f.key === 'mov').value).toBe(17);
    expect(d.fields.find((f) => f.key === 'trk').value).toBeCloseTo(92.8, 1);
    const near = solveNear(d.position, { lat: 52.31, lon: 4.76 });
    expect(near.lat).toBeCloseTo(52.3205, 3);
    expect(near.lon).toBeCloseTo(4.7357, 3);
  });
});

describe('other Mode S formats, parity states and edge cases', () => {
  test('corrupted DF17 frame has parity bad', () => {
    const d = decode('8D4840D6202CC371C32CE0576099');
    checkFields(d);
    expect(d.parity).toBe('bad');
    expect(d.callsign).toBe('KLM1023');
  });

  test('DF11 all-call: valid with II 0, valid with IC < 80, bad otherwise', () => {
    const build = (icao, ic) => {
      const b = new Uint8Array(7);
      b[0] = (11 << 3) | 5;
      b[1] = (icao >> 16) & 0xff; b[2] = (icao >> 8) & 0xff; b[3] = icao & 0xff;
      const p = parity(b) ^ ic;
      b[4] = (p >> 16) & 0xff; b[5] = (p >> 8) & 0xff; b[6] = p & 0xff;
      return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    };
    const sq = decode(build(0x4b1805, 0));
    checkFields(sq);
    expect(sq).toMatchObject({ df: 11, long: false, icao: '4b1805', parity: 'ok', kind: 'all-call', tc: null });

    const ii = decode(build(0x4b1805, 12));
    checkFields(ii);
    expect(ii.parity).toBe('ok');

    const bad = decode(build(0x4b1805, 0x1234));
    checkFields(bad);
    expect(bad.parity).toBe('bad');
  });

  test('DF4/DF20 altitude and DF5/DF21 squawk recover ICAO from parity', () => {
    const makeShort = (df, code13, icao) => {
      const b = new Uint8Array(7);
      b[0] = df << 3;
      b[2] = (code13 >> 8) & 0x1f;
      b[3] = code13 & 0xff;
      b[4] = (icao >> 16) & 0xff; b[5] = (icao >> 8) & 0xff; b[6] = icao & 0xff;
      const ap = parity(b);
      b[4] = (ap >> 16) & 0xff; b[5] = (ap >> 8) & 0xff; b[6] = ap & 0xff;
      return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    };
    // 38000 ft in 13-bit Q=1: n = 1560 = 0x618 -> 0x1838
    const df4 = decode(makeShort(4, 0x1838, 0x4b1805));
    checkFields(df4);
    expect(df4).toMatchObject({ df: 4, long: false, icao: '4b1805', parity: 'address', kind: 'altitude', altFt: 38000 });

    // Squawk 7700: A=7(111), B=7(111), C=0, D=0 -> A1(0x800)|A2(0x200)|A4(0x080)|B1(0x020)|B2(0x008)|B4(0x002) = 0x0aaa
    const df5 = decode(makeShort(5, 0x0aaa, 0x4b1805));
    checkFields(df5);
    expect(df5).toMatchObject({ df: 5, long: false, icao: '4b1805', parity: 'address', kind: 'squawk', squawk: '7700' });

    // DF0 ACAS short with 38000 ft
    const df0 = decode(makeShort(0, 0x1838, 0xabcdef));
    checkFields(df0);
    expect(df0).toMatchObject({ df: 0, long: false, icao: 'abcdef', parity: 'address', kind: 'altitude', altFt: 38000 });

    // DF20 & DF21 (112-bit Comm-B)
    const makeLong = (df, code13, icao) => {
      const b = new Uint8Array(14);
      b[0] = df << 3;
      b[2] = (code13 >> 8) & 0x1f; b[3] = code13 & 0xff;
      b[11] = (icao >> 16) & 0xff; b[12] = (icao >> 8) & 0xff; b[13] = icao & 0xff;
      const ap = parity(b);
      b[11] = (ap >> 16) & 0xff; b[12] = (ap >> 8) & 0xff; b[13] = ap & 0xff;
      return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    };
    const df20 = decode(makeLong(20, 0x1838, 0x123456));
    checkFields(df20);
    expect(df20).toMatchObject({ df: 20, long: true, icao: '123456', parity: 'address', kind: 'altitude', altFt: 38000 });

    const df21 = decode(makeLong(21, 0x0aaa, 0x123456));
    checkFields(df21);
    expect(df21).toMatchObject({ df: 21, long: true, icao: '123456', parity: 'address', kind: 'squawk', squawk: '7700' });

    const df16 = decode(makeLong(16, 0x1838, 0x123456));
    checkFields(df16);
    expect(df16).toMatchObject({ df: 16, long: true, icao: '123456', parity: 'address', kind: 'altitude', altFt: 38000 });
  });

  test('Gillham 100 ft altitude decoding (Q=0) for high altitudes and zero', () => {
    const makePos = (ac12) => {
      const b = new Uint8Array(14);
      b[0] = (17 << 3) | 5;
      b[1] = 0x4b; b[2] = 0x18; b[3] = 0x05;
      b[4] = 11 << 3;
      b[5] = (ac12 >> 4) & 0xff;
      b[6] = (ac12 & 0x0f) << 4;
      const p = parity(b);
      b[11] = (p >> 16) & 0xff; b[12] = (p >> 8) & 0xff; b[13] = p & 0xff;
      return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    };
    // 0 ft: B=011 (B2=1, B4=1), C=010 (C2=1) -> bit 9 (0x200) | bit 3 (0x008) | bit 1 (0x002) = 0x20a
    const at0 = decode(makePos(0x20a));
    checkFields(at0);
    expect(at0.altFt).toBe(0);
    // -1000 ft: B=000, C=010 (C2=1) -> 0x200
    expect(decode(makePos(0x200)).altFt).toBe(-1000);
    // Invalid Gillham (C=000, all zero after Q=0 except A1=1 -> 0x400)
    expect(decode(makePos(0x400)).altFt).toBeNull();
  });

  test('status type codes 28, 29, 31 and unknown TCs / DFs', () => {
    const makeDf17 = (tc, b4Low = 0, b5 = 0, b6 = 0) => {
      const b = new Uint8Array(14);
      b[0] = 0x8d; b[1] = 0x4b; b[2] = 0x18; b[3] = 0x05;
      b[4] = (tc << 3) | (b4Low & 7); b[5] = b5; b[6] = b6;
      const p = parity(b);
      b[11] = (p >> 16) & 0xff; b[12] = (p >> 8) & 0xff; b[13] = p & 0xff;
      return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    };
    // TC 28 subtype 1, emergency 1, squawk 7700 (0x0aaa shifted to bits 44..56: b5 low 5 bits = 0x0a, b6 = 0xaa -> emerg 1 = 001 -> b5 = 0x2a, b6 = 0xaa)
    const tc28 = decode(makeDf17(28, 1, 0x2a, 0xaa));
    checkFields(tc28);
    expect(tc28).toMatchObject({ kind: 'status', tc: 28, squawk: '7700', parity: 'ok' });

    const tc29 = decode(makeDf17(29));
    checkFields(tc29);
    expect(tc29).toMatchObject({ kind: 'status', tc: 29, parity: 'ok' });

    const tc31 = decode(makeDf17(31, 0));
    checkFields(tc31);
    expect(tc31).toMatchObject({ kind: 'status', tc: 31, parity: 'ok' });

    const tc25 = decode(makeDf17(25));
    checkFields(tc25);
    expect(tc25).toMatchObject({ kind: 'other', tc: 25, parity: 'ok' });
    expect(tc25.fields.find((f) => f.key === 'payload').says).toMatch(/could not be decoded/);

    // Unknown DF 24 (long)
    const df24 = decode('c000000000000000000000000000');
    checkFields(df24);
    expect(df24).toMatchObject({ df: 24, long: true, kind: 'other', icao: null, parity: 'bad' });
  });

  test('invalid and odd inputs return null without throwing', () => {
    for (const bad of [null, undefined, 123, '', 'abc', '8D4840D6', '8D4840D6202CC371C32CE057609Z',
      '8d000000000000', // DF17 in 7 bytes (length mismatch)
      '5d00000000000000000000000000', // DF11 in 14 bytes (length mismatch)
    ]) {
      expect(decode(bad)).toBeNull();
    }
  });
});

describe('CPR solver and NL zone boundaries', () => {
  test('PAIR_MS is 10000 and NL behaves at equator, mid-latitudes and poles', () => {
    expect(PAIR_MS).toBe(10000);
    expect(nl(0)).toBe(59);
    expect(nl(10.4)).toBe(59);
    expect(nl(10.5)).toBe(58);
    expect(nl(52.2572)).toBe(36);
    expect(nl(-52.2572)).toBe(36);
    expect(nl(87)).toBe(1);
    expect(nl(-89.5)).toBe(1);
  });

  test('solvePair returns null when even and odd straddle an NL boundary', () => {
    // 10.47047 deg separates NL=59 and NL=58
    const encodeCpr = (lat, lon, odd) => {
      const dLat = 360 / (odd ? 59 : 60);
      const yz = Math.floor(131072 * (((lat % dLat) + dLat) % dLat) / dLat + 0.5) % 131072;
      const ni = Math.max(nl(lat) - (odd ? 1 : 0), 1);
      const dLon = 360 / ni;
      const xz = Math.floor(131072 * (((lon % dLon) + dLon) % dLon) / dLon + 0.5) % 131072;
      return { odd, lat: yz, lon: xz, altFt: 30000, surface: false };
    };
    const even = encodeCpr(10.468, 8.54, false); // NL = 59
    const odd = encodeCpr(10.473, 8.54, true);   // NL = 58
    expect(solvePair(even, odd, true)).toBeNull();
    // Same side of boundary solves cleanly
    const oddSame = encodeCpr(10.469, 8.54, true);
    const solved = solvePair(even, oddSame, true);
    expect(solved).not.toBeNull();
    expect(solved.lat).toBeCloseTo(10.469, 3);
    expect(solved.lon).toBeCloseTo(8.54, 3);
  });
});
