import { describe, expect, test } from 'bun:test';
import { benchAirport, createTraffic } from './traffic.js';
import { fromHome } from '../server/aircraft.js';

const location = { lat: 47.3779, lon: 8.5403, alt: 408 }; // the example location

describe('synthetic traffic', () => {
  test('is deterministic for the same seed and time', () => {
    const a = createTraffic({ location, count: 50, seed: 3, start: 0 }).snapshot(120000);
    const b = createTraffic({ location, count: 50, seed: 3, start: 0 }).snapshot(120000);
    expect(a).toEqual(b);
    expect(createTraffic({ location, count: 50, seed: 4, start: 0 }).snapshot(120000)).not.toEqual(a);
  });

  test('keeps every aircraft inside the radius, with the fields the app reads', () => {
    const t = createTraffic({ location, radiusNm: 60, count: 250, seed: 1, start: 0 });
    for (const now of [0, 600000, 3600000]) {
      const ac = t.snapshot(now);
      expect(ac).toHaveLength(250);
      expect(new Set(ac.map((a) => a.hex)).size).toBe(250);
      for (const a of ac) {
        expect(fromHome(location, a.lat, a.lon).dist).toBeLessThan(60 * 1852);
        expect(a.alt_baro).toBeGreaterThan(1000);
        expect(a.alt_baro).toBeLessThan(42000);
        expect(a.pos_at).toBeLessThanOrEqual(now);
        for (const k of ['flight', 't', 'gs', 'track', 'baro_rate']) expect(a[k]).toBeDefined();
      }
    }
  });

  test('moves aircraft between snapshots and passes some close to home', () => {
    const t = createTraffic({ location, count: 80, seed: 1, start: 0 });
    const a = t.snapshot(10000), b = t.snapshot(20000);
    const moved = a.filter((x, i) => x.hex === b[i].hex && (x.lat !== b[i].lat || x.lon !== b[i].lon));
    expect(moved.length).toBeGreaterThan(70);
    expect(a.some((x) => fromHome(location, x.lat, x.lon).dist < 20000)).toBe(true);
  });

  test('places the bench airport north of home', () => {
    const { config, summary } = benchAirport(location);
    expect(config.runways.every((r) => r.lat > location.lat)).toBe(true);
    expect(summary(0).landing[0].id).toBe('14');
  });
});
