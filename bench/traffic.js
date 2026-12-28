// Deterministic synthetic traffic for the benchmark harness (bench/serve.js): `count` aircraft
// flying straight lines (and a few circles) through the configured radius, generated relative to
// the configured location at runtime, so no real position ever lands in a fixture.
// The same (location, count, seed) gives the same sky at the same elapsed time.
const R = 6371000, RAD = Math.PI / 180, KT = 0.514444, FT = 0.3048;

// mulberry32: tiny seeded PRNG
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const AIRLINES = ['SWR', 'EZY', 'DLH', 'AFR', 'BAW', 'KLM', 'UAE', 'RYR', 'EDW', 'AUA'];
const TYPES = [['A320', 'AIRBUS A-320'], ['B738', 'BOEING 737-800'], ['A333', 'AIRBUS A-330-300'],
  ['E190', 'EMBRAER ERJ-190'], ['BCS3', 'AIRBUS A-220-300'], ['B77W', 'BOEING 777-300ER']];
const GA = [['C172', 'CESSNA 172'], ['PC12', 'PILATUS PC-12'], ['DA40', 'DIAMOND DA-40']];

// Flight phases: share of the fleet, altitude (ft), ground speed (kt), vertical rate (fpm).
const PHASES = [
  { share: 0.55, alt: [28000, 41000], gs: [420, 520], vs: [0, 0] },        // cruise
  { share: 0.25, alt: [3000, 18000], gs: [220, 320], vs: [-1800, 2400] },  // climb / descent
  { share: 0.12, alt: [1500, 6000], gs: [80, 140], vs: [-300, 300], ga: true },
  { share: 0.08, alt: [4000, 12000], gs: [180, 240], vs: [0, 0], circle: true }, // holding
];

export function createTraffic({ location, radiusNm = 60, count = 150, seed = 1, start = Date.now() }) {
  const radius = Math.min(radiusNm * 1852, 110000) * 0.95;
  const random = rng(seed);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const between = ([lo, hi]) => lo + random() * (hi - lo);
  const flights = Array.from({ length: count }, (_, i) => {
    let u = random(), phase = PHASES[0];
    for (const p of PHASES) { if (u < p.share) { phase = p; break; } u -= p.share; }
    const [t, desc] = pick(phase.ga ? GA : TYPES);
    // One in eight passes within 3 km of home, so "Next overhead" is never empty.
    const offset = (i % 8 === 0 ? random() * 3000 : random() * radius) * (random() < 0.5 ? -1 : 1);
    return {
      i, t, desc, phase,
      track: random() * 360,
      offset,
      along0: (random() * 2 - 1) * radius,
      alt: between(phase.alt), gs: between(phase.gs), vs: Math.round(between(phase.vs) / 64) * 64,
      airline: pick(AIRLINES), number: 100 + Math.floor(random() * 8900),
      stagger: Math.floor(random() * 1000),
      turn: (random() < 0.5 ? -1 : 1) * 1.5, // deg/s, circles only
    };
  });

  // East/north metres from home -> lat/lon.
  const toLatLon = (x, y) => ({
    lat: location.lat + (y / R) / RAD,
    lon: location.lon + (x / (R * Math.cos(location.lat * RAD))) / RAD,
  });

  function state(f, elapsed) {
    const v = f.gs * KT;
    if (f.phase.circle) {
      const r = v / (Math.abs(f.turn) * RAD); // turn radius
      const angle = f.track * RAD + f.turn * RAD * elapsed;
      const cx = Math.sin(f.track * RAD) * f.along0 / 2, cy = Math.cos(f.track * RAD) * f.along0 / 2;
      const x = cx + r * Math.cos(angle), y = cy + r * Math.sin(angle);
      // heading is tangent to the circle
      const track = ((90 - (angle / RAD + (f.turn > 0 ? 90 : -90))) % 360 + 360) % 360;
      return { lap: 0, x, y, track, alt: f.alt * FT, vs: 0 };
    }
    // Straight line across the circle; leaving one side starts a new flight on the other.
    const half = Math.sqrt(Math.max(radius * radius - f.offset * f.offset, 1e6));
    const travelled = f.along0 + half + v * elapsed;
    const lap = Math.floor(travelled / (2 * half));
    const along = travelled - lap * 2 * half - half;
    const tr = f.track * RAD;
    const x = along * Math.sin(tr) + f.offset * Math.cos(tr), y = along * Math.cos(tr) - f.offset * Math.sin(tr);
    // Climbs and descents bounce between 1,500 and 39,000 ft so altitudes stay plausible.
    const span = (39000 - 1500) * FT, raw = f.alt * FT - 1500 * FT + (f.vs / 60) * FT * elapsed;
    const m = ((raw % (2 * span)) + 2 * span) % (2 * span);
    const alt = 1500 * FT + (m < span ? m : 2 * span - m);
    const vs = f.vs * (m < span ? 1 : -1);
    return { lap, x, y, track: f.track, alt, vs };
  }

  function snapshot(now = Date.now()) {
    const ac = [];
    for (const f of flights) {
      // Positions update once a second, staggered per aircraft, like a receiver.
      const posAt = Math.floor((now - f.stagger) / 1000) * 1000 + f.stagger;
      const s = state(f, (posAt - start) / 1000);
      const { lat, lon } = toLatLon(s.x, s.y);
      const altFt = Math.round(s.alt / FT / 25) * 25;
      ac.push({
        hex: (0x4b0000 + f.i * 64 + (s.lap % 64)).toString(16),
        flight: `${f.airline}${(f.number + s.lap) % 10000}`.padEnd(8),
        r: `HB-${String.fromCharCode(65 + (f.i % 26))}${String.fromCharCode(65 + ((f.i * 7 + s.lap) % 26))}${String.fromCharCode(65 + (f.i % 13))}`,
        t: f.t, desc: f.desc, squawk: String(1000 + (f.i % 6777)).padStart(4, '0'),
        lat, lon, alt_baro: altFt, alt_geom: altFt + 150,
        gs: f.gs, track: Math.round(s.track * 10) / 10, baro_rate: s.vs, geom_rate: s.vs,
        pos_at: posAt, src: 'bench',
      });
    }
    return ac;
  }

  return { snapshot };
}

// A made-up airport 12 km north of home, so runway lines and the airport panel have something to show.
export function benchAirport(location) {
  const y = 12000, lat = location.lat + (y / R) / RAD, lon = location.lon;
  const end = (id, hdg, m) => ({
    id, hdg,
    lat: lat + (m * Math.cos(hdg * RAD) / R) / RAD,
    lon: lon + (m * Math.sin(hdg * RAD) / (R * Math.cos(lat * RAD))) / RAD,
  });
  const config = { icao: 'XBEN', name: 'Bench', runways: [end('14', 137, -1500), end('32', 317, 1500)] };
  const summary = (now) => ({
    icao: 'XBEN', name: 'Bench', landing: [{ id: '14', n: 6 }], departing: [{ id: '32', n: 4 }], concept: null,
    metar: {
      raw: 'XBEN 111220Z 13008KT 9999 FEW040 08/02 Q1021 NOSIG', at: now - 600000, wdir: 130, wspd: 8, wgst: null,
      visib: '6+', clouds: [{ cover: 'FEW', base: 4000 }], temp: 8, dewp: 2, qnh: 1021, cat: 'VFR', wx: null,
    },
    wind: [{ id: '14', head: 8, cross: 1 }, { id: '32', head: -8, cross: 1 }],
    runways: config.runways,
  });
  return { config, summary };
}
