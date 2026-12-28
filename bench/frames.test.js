import { describe, expect, test } from 'bun:test';
import { distance } from '../core/geo.js';
import { decode, nl, solveNear, solvePair } from '../core/mode-s.js';
import { createAntenna, isMute } from './antenna.js';
import {
  bytesToHex, encodeAllCall, encodeAltitude, encodeBeast, encodeIdentity,
  encodePosition, encodeSquawk, encodeVelocity, levelToBeastByte,
} from './frames.js';

describe('Mode S encoder -> decoder round-trips', () => {
  test('positions across all quadrants, hemispheres and near NL boundaries', () => {
    const cases = [
      // Zurich (NE), New York (NW), Sydney (SE), Buenos Aires (SW)
      { name: 'Zurich', lat: 47.3779, lon: 8.5403, alt_baro: 36000 },
      { name: 'New York', lat: 40.6413, lon: -73.7781, alt_baro: 28000 },
      { name: 'Sydney', lat: -33.8688, lon: 151.2093, alt_baro: 12500 },
      { name: 'Buenos Aires', lat: -34.8222, lon: -58.5358, alt_baro: 4500 },
      // Equator, prime meridian, antimeridian
      { name: 'Equator E', lat: 0.012, lon: 0.015, alt_baro: 32000 },
      { name: 'Equator W', lat: -0.012, lon: -0.015, alt_baro: 32000 },
      { name: 'Dateline E', lat: 18.2, lon: 179.92, alt_baro: 35000 },
      { name: 'Dateline W', lat: -18.2, lon: -179.92, alt_baro: 35000 },
      // Near NL transition latitudes (both sides, just clear of the transition)
      { name: 'NL 59/58 N below', lat: 10.45, lon: 103.8, alt_baro: 39000 },
      { name: 'NL 59/58 N above', lat: 10.50, lon: 103.8, alt_baro: 39000 },
      { name: 'NL 59/58 S', lat: -10.50, lon: -77.1, alt_baro: 34000 },
      { name: 'High lat N', lat: 64.13, lon: -21.94, alt_baro: 37000 },
      { name: 'High lat S', lat: -54.84, lon: -68.30, alt_baro: 22000 },
      { name: 'Very high lat', lat: 78.24, lon: 15.46, alt_baro: 31000 },
      // Extreme altitudes: low, negative, > 50,175 ft (Gillham)
      { name: 'Low alt', lat: 47.46, lon: 8.55, alt_baro: 1425 },
      { name: 'Negative alt', lat: 31.5, lon: 35.4, alt_baro: -700 },
      { name: 'Gillham high', lat: 47.3779, lon: 8.5403, alt_baro: 56000 },
    ];

    for (const c of cases) {
      const plane = { hex: '4b1805', ...c };
      const even = decode(bytesToHex(encodePosition(plane, false)));
      const odd = decode(bytesToHex(encodePosition(plane, true)));
      expect(even.parity).toBe('ok');
      expect(odd.parity).toBe('ok');
      expect(even.kind).toBe('position');
      expect(odd.kind).toBe('position');
      expect(even.altFt).toBe(c.alt_baro);
      expect(odd.altFt).toBe(c.alt_baro);

      // Both latestOdd=false and latestOdd=true solve within CPR quantization (~5 m)
      for (const latestOdd of [false, true]) {
        const solved = solvePair(even.position, odd.position, latestOdd);
        expect(solved).not.toBeNull();
        expect(distance(c, solved)).toBeLessThan(20);
      }
      // Local CPR near a reference 50 km away
      const near = solveNear(even.position, { lat: c.lat + 0.3, lon: c.lon - 0.3 });
      expect(distance(c, near)).toBeLessThan(20);
    }
  });

  test('velocities across tracks, speeds and climbs/descents of both signs', () => {
    const cases = [
      { gs: 450, track: 0, baro_rate: 0 },
      { gs: 480, track: 90, baro_rate: 1920 },
      { gs: 310, track: 180, baro_rate: -1536 },
      { gs: 220, track: 270, baro_rate: 640 },
      { gs: 412, track: 42.5, baro_rate: -832 },
      { gs: 135, track: 317.8, baro_rate: 1280 },
      { gs: 520, track: 215.3, geom_rate: -2176 },
      { gs: 0, track: 0, baro_rate: 0 },
      { gs: 1200, track: 125, baro_rate: 3200 }, // supersonic (subtype 2)
    ];
    for (const c of cases) {
      const d = decode(bytesToHex(encodeVelocity({ hex: '4b1805', alt_baro: 30000, alt_geom: 30450, ...c })));
      expect(d.parity).toBe('ok');
      expect(d.kind).toBe('velocity');
      expect(Math.abs(d.velocity.gs - c.gs)).toBeLessThan(c.gs > 1000 ? 4 : 1.5);
      if (c.gs > 0) {
        const diff = Math.abs(((d.velocity.track - c.track + 540) % 360) - 180);
        expect(diff).toBeLessThan(1.5);
      }
      expect(d.velocity.vs).toBe(c.baro_rate ?? c.geom_rate);
    }
  });

  test('identity, all-call, DF4 altitude and DF5 squawk round-trip', () => {
    const id = decode(bytesToHex(encodeIdentity({ hex: '4840d6', flight: 'SWR123A ' })));
    expect(id).toMatchObject({ df: 17, icao: '4840d6', parity: 'ok', kind: 'identity', callsign: 'SWR123A' });

    const ac = decode(bytesToHex(encodeAllCall({ hex: '4b1805' })));
    expect(ac).toMatchObject({ df: 11, icao: '4b1805', parity: 'ok', kind: 'all-call' });

    for (const alt of [-1000, 0, 4500, 36000, 50175, 55000]) {
      const df4 = decode(bytesToHex(encodeAltitude({ hex: '4b1805', alt_baro: alt })));
      expect(df4).toMatchObject({ df: 4, icao: '4b1805', parity: 'address', kind: 'altitude', altFt: alt });
    }

    for (const sq of ['0000', '1000', '1200', '7000', '7700', '2345']) {
      const df5 = decode(bytesToHex(encodeSquawk({ hex: '4b1805', squawk: sq })));
      expect(df5).toMatchObject({ df: 5, icao: '4b1805', parity: 'address', kind: 'squawk', squawk: sq });
    }
  });

  test('Beast signal byte scaling matches sqrt(power) * 255', () => {
    expect(levelToBeastByte(0)).toBe(255);
    expect(levelToBeastByte(-6.0206)).toBe(127);
    expect(levelToBeastByte(-20)).toBe(26);
    expect(levelToBeastByte(-31)).toBe(7);
    expect(levelToBeastByte(NaN)).toBe(0);
    // Escaping check: ensure 0x1a inside payload/timestamp is doubled
    const payload = new Uint8Array([0x1a, 0x00, 0x1a, 0x00, 0x00, 0x00, 0x1a]);
    const framed = encodeBeast(payload, 0, -10);
    expect(framed[0]).toBe(0x1a);
    expect(framed[1]).toBe(0x32);
    expect(framed.length).toBe(2 + 6 + 1 + 7 + 3); // 3 escaped 0x1a bytes
  });
});

describe('antenna frames agree with aircraft.json and stats.json', () => {
  const location = { lat: 47.3779, lon: 8.5403, alt: 408, eyeHeightM: 1.7 };
  const T = 1_800_000_000_000;
  const adsbHex = [0x4b0100, 0x4b0140, 0x4b0180].map((n) => n.toString(16)).find((h) => !isMute(h));
  const muteHex = Array.from({ length: 40 }, (_, i) => (0x4b0100 + i).toString(16)).find(isMute);
  const planes = [
    { hex: adsbHex, lat: location.lat + 0.1, lon: location.lon, alt_baro: 32000, gs: 420, track: 90, baro_rate: 640, pos_at: T, flight: 'SWR100  ', squawk: '1000' },
    { hex: muteHex, lat: location.lat + 0.15, lon: location.lon, alt_baro: 14000, gs: 250, track: 180, pos_at: T, squawk: '7000' },
  ];

  test('frame count, decoded addresses, levels and determinism match tick counts', () => {
    const a1 = createAntenna({ location, seed: 7 });
    const a2 = createAntenna({ location, seed: 7 });
    const all1 = [], all2 = [];
    for (let s = 0; s < 10; s++) {
      all1.push(...a1.tick(planes, T + s * 1000));
      all2.push(...a2.tick(planes, T + s * 1000));
    }
    expect(all1.map((f) => [f.t, f.hex, f.level])).toEqual(all2.map((f) => [f.t, f.hex, f.level]));
    const snap = a1.aircraft(T + 9000);
    expect(all1.length).toBe(snap.messages);
    expect(a1.stats(T + 9000).last1min.messages).toBe(all1.length);

    // Every emitted frame decodes cleanly and belongs to one of our two planes
    const byHex = new Map();
    for (const f of all1) {
      const d = decode(f.hex);
      expect(d).not.toBeNull();
      expect([adsbHex, muteHex]).toContain(d.icao);
      byHex.set(d.icao, (byHex.get(d.icao) ?? 0) + 1);
      if (d.icao === muteHex) expect(['all-call', 'altitude', 'squawk']).toContain(d.kind);
      else expect(['position', 'velocity', 'identity', 'all-call']).toContain(d.kind);
    }
    for (const ac of snap.aircraft) {
      expect(byHex.get(ac.hex)).toBe(ac.messages);
    }
  });
});
