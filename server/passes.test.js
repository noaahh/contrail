import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createPassRecorder, QUIET_MS } from './passes.js';
import { openStore } from './store.js';

const HOME = { lat: 47.3779, lon: 8.5403, alt: 400 };
const M_LAT = 111195, M_LON = M_LAT * Math.cos(HOME.lat * Math.PI / 180);
const T0 = 1_800_000_000_000;

// A straight flight heading north at 200 m/s, offsetM east of home, reported every stepS seconds
// from 30 km south to 30 km north; t0 is when it passes abeam home.
function flight({ hex = 'abc123', offsetM = 1000, altFt = 10000, stepS = 10, t0 = T0, src = 'adsb.lol', from = -30000, to = 30000 } = {}) {
  const out = [];
  for (let y = from; y <= to; y += 200 * stepS) out.push({
    hex, flight: 'SWR8  ', r: 'HB-JNA', t: 'B77W', lat: HOME.lat + y / M_LAT, lon: HOME.lon + offsetM / M_LON,
    alt_baro: altFt, alt_geom: altFt, pos_at: t0 + (y / 200) * 1000, src,
  });
  return out;
}
const recorder = (extra) => {
  const rows = [];
  return { rows, r: createPassRecorder({ home: HOME, passKm: 8, minElevDeg: 10, onPass: (p) => rows.push(p), ...extra }) };
};
// Feed reports one by one, as polls would.
const play = (r, reports, { own = false } = {}) => { for (const a of reports) r.observe([a], { own }, a.pos_at); };

test('one pass: one row at the observed closest approach, interpolated between 10 s reports', () => {
  const { rows, r } = recorder();
  play(r, flight({ offsetM: 1500 }));
  r.sweep(T0 + 1e6);
  assert.equal(rows.length, 1);
  const [p] = rows;
  assert.equal(p.hex, 'abc123');
  assert.equal(p.callsign, 'SWR8');
  assert.equal(p.type, 'B77W');
  assert.ok(Math.abs(p.dist - 1500) < 5, `closest ${p.dist} m`); // reports are 2 km apart; the segment finds 1.5 km
  assert.ok(Math.abs(p.at - T0) < 100, 'time of closest approach');
  assert.ok(Math.abs(p.bearing - 90) < 1, `bearing ${p.bearing}`);
  assert.ok(Math.abs(p.alt - 3048) < 1);
  assert.ok(p.maxElev >= p.elev && p.elev > 60, `${p.elev} ${p.maxElev}`);
  assert.equal(p.src, 'adsb.lol');
});

test('two sources reporting the same flight still give one row; own is kept', () => {
  const { rows, r } = recorder();
  const pub = flight({ stepS: 10 }), own = flight({ stepS: 1, src: 'garden' });
  // interleaved by time as the feed would deliver them, plus late duplicates from the public API
  const all = [...pub.map((a) => ({ a, own: false })), ...own.map((a) => ({ a, own: true }))].sort((x, y) => x.a.pos_at - y.a.pos_at);
  for (const { a, own: o } of all) { r.observe([a], { own: o }, a.pos_at); r.observe([pub[0]], {}, a.pos_at); }
  r.sweep(T0 + 1e6);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].own, true);
});

test('an aircraft that leaves and comes back later is two passes; wobbling at the edge is not', () => {
  const { rows, r } = recorder();
  play(r, flight({ t0: T0 }));
  play(r, flight({ t0: T0 + 20 * 60000 })); // back 20 min later
  r.sweep(T0 + 1e7);
  assert.equal(rows.length, 2);

  const edge = recorder();
  // a holding pattern around the edge: in to 7.5 km, out to 8.5 km, in again, out for good
  const around = [7.5, 8.5, 7.6, 8.6, 7.7, 12, 20].map((km, i) => ({ ...flight()[0], lat: HOME.lat + km * 1000 / M_LAT, lon: HOME.lon, pos_at: T0 + i * 40000 }));
  play(edge.r, around);
  edge.r.sweep(T0 + 1e7);
  assert.equal(edge.rows.length, 1);
  assert.ok(Math.abs(edge.rows[0].dist - 7500) < 1);
});

test('a pass between two reports 90 s apart (a rate-limited feed) is still found', () => {
  const { rows, r } = recorder();
  play(r, flight({ stepS: 90, from: -9000, to: 9000 })); // 9 km either side: no report within 8 km
  r.sweep(T0 + 1e7);
  assert.equal(rows.length, 1);
  assert.ok(Math.abs(rows[0].dist - 1000) < 5, rows[0].dist);
});

test('a pass that ends in silence (landed, out of range) is written after the quiet time', () => {
  const { rows, r } = recorder();
  play(r, flight({ to: 0 })); // last report right over home
  r.sweep(T0 + QUIET_MS / 2);
  assert.equal(rows.length, 0);
  r.sweep(T0 + QUIET_MS + 1000);
  assert.equal(rows.length, 1);
});

test('blocked sectors and the minimum elevation apply at the closest approach', () => {
  // 6 km east at 3,800 ft: about 7° up, behind a hill to the east below 8°
  const low = flight({ offsetM: 6000, altFt: 3800 });
  const blocked = recorder({ minElevDeg: 0, blocked: [[45, 135, 8]] });
  play(blocked.r, low);
  blocked.r.sweep(T0 + 1e7);
  assert.equal(blocked.rows.length, 0);

  const west = recorder({ minElevDeg: 0, blocked: [[45, 135, 8]] });
  play(west.r, flight({ offsetM: -6000, altFt: 3800 })); // same, but to the west: open view
  west.r.sweep(T0 + 1e7);
  assert.equal(west.rows.length, 1);

  const tooLow = recorder({ minElevDeg: 10 });
  play(tooLow.r, flight({ offsetM: -6000, altFt: 3800 }));
  tooLow.r.sweep(T0 + 1e7);
  assert.equal(tooLow.rows.length, 0);

  const far = recorder();
  play(far.r, flight({ offsetM: 9000 }));
  far.r.sweep(T0 + 1e7);
  assert.equal(far.rows.length, 0);
});

test('ground traffic and reports without altitude are ignored', () => {
  const { rows, r } = recorder({ minElevDeg: 0 });
  play(r, flight().map((a) => ({ ...a, alt_baro: 'ground', alt_geom: undefined })));
  r.sweep(T0 + 1e7);
  assert.equal(rows.length, 0);
});

test('a restart mid-pass: the flushed half and the rest become one stored row', () => {
  const store = openStore(null);
  const reports = flight({ offsetM: 1200 });
  const half = reports.findIndex((a) => a.pos_at > T0 - 15000);
  const before = createPassRecorder({ home: HOME, passKm: 8, minElevDeg: 10, onPass: (p) => store.recordPass(p) });
  play(before, reports.slice(0, half));
  before.flush(); // shutting down, still 3 km south
  const after = createPassRecorder({ home: HOME, passKm: 8, minElevDeg: 10, onPass: (p) => store.recordPass(p) });
  play(after, reports.slice(half));
  after.sweep(T0 + 1e7);
  const rows = store.history();
  assert.equal(rows.length, 1);
  assert.ok(Math.abs(rows[0].dist - 1200) < 50, rows[0].dist);
  assert.ok(rows[0].firstAt <= T0 - 25000, 'starts where the first half entered'); // about 6 km south at 200 m/s
  assert.ok(rows[0].lastAt > T0);
  store.close();
});
