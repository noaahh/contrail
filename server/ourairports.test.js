import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autoAirports, buildAirport, createAirportData, parseCsv, REFRESH_MS, selectAirports } from './ourairports.js';
import { AUTO_AIRPORTS } from './config.js';

test('CSV: quoted commas, doubled quotes, line breaks, empty fields, CRLF, BOM, blank lines', () => {
  assert.deepEqual(parseCsv('a,b,c\n1,"x, y","say ""hi"""\n'), [['a', 'b', 'c'], ['1', 'x, y', 'say "hi"']]);
  assert.deepEqual(parseCsv('"multi\nline",2\r\n3,\r\n,\n'), [['multi\nline', '2'], ['3', ''], ['', '']]);
  assert.deepEqual(parseCsv('﻿"id",x\n\n1,2'), [['id', 'x'], ['1', '2']]); // BOM, blank line, no final newline
  assert.deepEqual(parseCsv('1,,3,'), [['1', '', '3', '']]);
  assert.deepEqual(parseCsv('"",""""\n'), [['', '"']]);
  assert.deepEqual(parseCsv('a,"open\n'), [['a', 'open\n']]); // unterminated quote: the rest of the file
  assert.deepEqual(parseCsv(''), []);
});

// Small stand-ins for the OurAirports files, with their real headers.
const AIRPORT_COLS = ['id', 'ident', 'type', 'name', 'latitude_deg', 'longitude_deg', 'elevation_ft', 'continent', 'iso_country', 'iso_region', 'municipality', 'scheduled_service', 'icao_code', 'iata_code', 'gps_code', 'local_code', 'home_link', 'wikipedia_link', 'keywords'];
const RUNWAY_COLS = ['id', 'airport_ref', 'airport_ident', 'length_ft', 'width_ft', 'surface', 'lighted', 'closed', 'le_ident', 'le_latitude_deg', 'le_longitude_deg', 'le_elevation_ft', 'le_heading_degT', 'le_displaced_threshold_ft', 'he_ident', 'he_latitude_deg', 'he_longitude_deg', 'he_elevation_ft', 'he_heading_degT', 'he_displaced_threshold_ft'];
const quote = (v) => (v == null ? '' : typeof v === 'number' ? String(v) : `"${String(v).replaceAll('"', '""')}"`);
const csv = (cols, rows) => [cols.map(quote).join(','), ...rows.map((r) => cols.map((c) => quote(r[c])).join(','))].join('\n') + '\n';

const HOME = { lat: 10, lon: 20 };
let n = 0;
const airport = (ident, type, lat, lon, extra) => ({ id: ++n, ident, type, name: `${ident} Field`, latitude_deg: lat, longitude_deg: lon, elevation_ft: 500, scheduled_service: 'yes', icao_code: ident, gps_code: ident, ...extra });
const runway = (ap, le, he, extra) => ({
  id: ++n, airport_ref: ap.id, airport_ident: ap.ident, length_ft: 8000, width_ft: 150, surface: 'ASP', lighted: 1, closed: 0,
  le_ident: le[0], le_latitude_deg: le[1], le_longitude_deg: le[2], he_ident: he[0], he_latitude_deg: he[1], he_longitude_deg: he[2], ...extra,
});

// 0.1° of latitude is 6 nm.
const big = airport('XBIG', 'large_airport', 10.5, 20, { name: 'Big "Intl", Airport' }); // 30 nm north
const mid = airport('XMID', 'medium_airport', 10, 20.2); // 11.8 nm east, scheduled
const base = airport('XBAS', 'medium_airport', 9.85, 20, { scheduled_service: 'no', elevation_ft: null }); // 9 nm south, no airline
const grass = airport('XGRS', 'medium_airport', 10.02, 20);
const shut = airport('XCLS', 'medium_airport', 10.03, 20);
const nopos = airport('XNOP', 'medium_airport', 10.04, 20);
const small = airport('XSML', 'small_airport', 10.05, 20);
const heli = airport('XHEL', 'heliport', 10.01, 20);
const far = airport('XFAR', 'large_airport', 10.9, 20); // 54 nm
const remote = airport('XREM', 'medium_airport', 30, 20, { icao_code: '', gps_code: 'XREM', ident: 'XX-0001' }); // far away, no ICAO code
const AIRPORTS = csv(AIRPORT_COLS, [big, mid, base, grass, shut, nopos, small, heli, far, remote]);
const RUNWAYS = csv(RUNWAY_COLS, [
  // Main runway east-west with a displaced 09 threshold; the short cross runway has no headings.
  runway(big, ['09', 10.5, 19.98], ['27', 10.5, 20.02], { length_ft: 14000, le_heading_degT: 90, he_heading_degT: 270, le_displaced_threshold_ft: 1000, surface: 'CONC' }),
  runway(big, ['18', 10.51, 20.01], ['36', 10.49, 20.01], { length_ft: 7000, surface: 'ASPH-G' }),
  runway(big, ['05', 10.5, 20], ['23', 10.501, 20.001], { surface: 'GRASS' }),
  runway(mid, ['12', 10.005, 20.195], ['30', 9.995, 20.205], { le_heading_degT: 135, he_heading_degT: 315 }),
  runway(base, ['01', 9.84, 20], ['19', 9.86, 20], { le_heading_degT: 0, he_heading_degT: 180, le_elevation_ft: 480, he_elevation_ft: 520 }),
  runway(grass, ['06', 10.02, 20], ['24', 10.021, 20.01], { surface: 'TURF' }),
  runway(shut, ['06', 10.03, 20], ['24', 10.031, 20.01], { closed: 1 }),
  runway(nopos, ['06', null, null], ['24', null, null]),
  runway(small, ['10', 10.05, 20], ['28', 10.05, 20.01], { le_heading_degT: 90, he_heading_degT: 270 }),
  runway(far, ['10', 10.9, 20], ['28', 10.9, 20.01]),
  runway(remote, ['07', 30, 20], ['25', 30, 20.01]),
]);
const select = (opts) => selectAirports(AIRPORTS, RUNWAYS, { location: HOME, ...AUTO_AIRPORTS, ...opts });
const near = (a, b, m = 1) => Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 111000 * Math.cos(a.lat * Math.PI / 180)) < m;

test('selection: types, distance, an open hard runway with positions; weighted by size and airline service', () => {
  const { airports, warnings } = select();
  // XMID 11.8 nm x2 = 24, XBIG 30 x1, XBAS 9 nm x2 x2 = 36; grass, closed, unpositioned, heliport, small and far are out.
  assert.deepEqual(airports.map((a) => a.icao), ['XMID', 'XBIG', 'XBAS']);
  assert.deepEqual(warnings, []);
  assert.deepEqual(select({ max: 2 }).airports.map((a) => a.icao), ['XMID', 'XBIG']);
  assert.deepEqual(select({ types: ['large_airport'], maxDistanceNm: 60 }).airports.map((a) => a.icao), ['XBIG', 'XFAR']);
  assert.equal(select({ types: ['small_airport'] }).airports[0].icao, 'XSML');
  assert.deepEqual(selectAirports(AIRPORTS, RUNWAYS, { ...AUTO_AIRPORTS, location: { lat: -40, lon: 100 } }).airports, []);
});

test('an airport in the config shape: landing thresholds, true headings, elevation, landing options', () => {
  const [mid, big, base] = select().airports;
  assert.equal(big.name, 'Big "Intl", Airport');
  assert.equal(big.elevFt, 500);
  assert.deepEqual(big.runways.map((r) => [r.id, r.hdg]), [['09', 90], ['27', 270], ['18', 180], ['36', 0]]); // 18/36 from positions
  assert.ok(near(big.runways[0], { lat: 10.5, lon: 19.98 + 304.8 / (6371000 * Math.cos(10.5 * Math.PI / 180)) * 180 / Math.PI })); // 1000 ft in
  assert.ok(near(big.runways[1], { lat: 10.5, lon: 20.02 }));
  assert.deepEqual(big.landingOptions, ['09', '27']); // the cross runway is half as long
  assert.deepEqual(big.concepts, {});
  assert.deepEqual(mid.landingOptions, ['12', '30']);
  assert.equal(base.elevFt, 500); // none for the field: the runway ends' average
  // No elevation anywhere: classify() could not tell low traffic from high.
  assert.equal(buildAirport({ ...base, elevation_ft: '' }, [runway(base, ['01', 9.84, 20], ['19', 9.86, 20])]), null);
});

test('overrides: pinned first, partial ones add to the data, unknown ones need the full entry', () => {
  const { airports, warnings } = select({
    max: 2,
    overrides: [
      { icao: 'XBIG', name: 'Big', concepts: { 27: 'West flow' }, landingOptions: ['27', '99'] },
      { icao: 'XREM' }, // far beyond maxDistanceNm, matched by its GPS code
      { icao: 'XNEW', name: 'New', elevFt: 100, runways: [{ id: '03', lat: 10, lon: 20, hdg: 30 }] },
      { icao: 'XNOP' }, // no positioned runway in the data
      { icao: 'XGHO', concepts: {} },
    ],
  });
  assert.deepEqual(airports.map((a) => a.icao), ['XBIG', 'XREM', 'XNEW']); // overrides go over max
  const [b, , x] = airports;
  assert.equal(b.name, 'Big');
  assert.deepEqual(b.concepts, { 27: 'West flow' });
  assert.deepEqual(b.landingOptions, ['27']);
  assert.equal(b.runways.length, 4);
  assert.deepEqual(x.landingOptions, ['03']);
  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /XBIG: landingOptions 99/);
  assert.match(warnings[1], /XNOP is not in the airport data/);
  assert.match(warnings[2], /XGHO/);
  // With room to spare, the rest follow in their usual order.
  assert.deepEqual(select({ overrides: [{ icao: 'XBAS' }] }).airports.map((a) => a.icao), ['XBAS', 'XMID', 'XBIG']);
});

// A fake OurAirports host: counts requests, can go offline or serve an error page.
function host(files = { 'airports.csv': AIRPORTS, 'runways.csv': RUNWAYS }) {
  const h = { requests: 0, mode: 'up' };
  h.fetch = async (url) => {
    h.requests++;
    if (h.mode === 'offline') throw new Error('fetch failed');
    if (h.mode === 'html') return new Response('<html>maintenance</html>');
    return new Response(files[url.split('/').pop()] ?? '', { status: files[url.split('/').pop()] ? 200 : 404 });
  };
  return h;
}
const age = (dir, ms) => {
  const t = (Date.now() - ms) / 1000;
  for (const f of ['airports.csv', 'runways.csv']) utimesSync(join(dir, f), t, t);
};

test('data cache: downloads when missing, reuses while fresh, refreshes when stale, offline keeps the old copy', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'plane-gazing-data-')), 'data'), h = host(), logs = [];
  const files = createAirportData({ dir, fetch: h.fetch, log: (m) => logs.push(m) });

  const paths = await files();
  assert.equal(h.requests, 2);
  assert.equal(readFileSync(paths['runways.csv'], 'utf8'), RUNWAYS);
  await files();
  assert.equal(h.requests, 2); // fresh: no download

  age(dir, REFRESH_MS + 60000);
  await files();
  assert.equal(h.requests, 4); // stale: downloaded again
  assert.ok(Date.now() - (await Bun.file(paths['airports.csv']).lastModified) < 60000);

  age(dir, REFRESH_MS + 60000);
  h.mode = 'offline';
  assert.equal(readFileSync((await files())['airports.csv'], 'utf8'), AIRPORTS); // the old copy
  assert.match(logs[0], /airports\.csv not refreshed \(fetch failed\), using the copy from/);
  const tries = h.requests;
  await files();
  assert.equal(h.requests, tries); // waits before trying again
  await files(Date.now() + 7 * 3600000);
  assert.ok(h.requests > tries);

  h.mode = 'html'; // an error page never replaces the data
  await files(Date.now() + 14 * 3600000);
  assert.equal(readFileSync(paths['airports.csv'], 'utf8'), AIRPORTS);
  assert.equal(existsSync(`${paths['airports.csv']}.part`), false);
});

test('data cache: offline with no copy fails, and works once the network is back', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plane-gazing-data-')), h = host();
  h.mode = 'offline';
  const files = createAirportData({ dir, fetch: h.fetch, log: () => {} });
  await assert.rejects(files(), /no airport data: fetch failed/);
  h.mode = 'up';
  await files();
  assert.equal(existsSync(join(dir, 'airports.csv')), true);
});

test('autoAirports: works the list out once per data download', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plane-gazing-data-')), h = host();
  writeFileSync(join(dir, 'airports.csv'), AIRPORTS);
  writeFileSync(join(dir, 'runways.csv'), RUNWAYS);
  const resolve = autoAirports({ ...AUTO_AIRPORTS, location: HOME }, { dir, fetch: h.fetch, log: () => {} });
  const first = await resolve();
  assert.deepEqual(first.map((a) => a.icao), ['XMID', 'XBIG', 'XBAS']);
  assert.equal(await resolve(), first); // same files, same list
  assert.equal(h.requests, 0); // a fresh cache needs no network
  age(dir, REFRESH_MS + 60000);
  const again = await resolve();
  assert.equal(h.requests, 2);
  assert.notEqual(again, first);
  assert.deepEqual(again, first);
});
