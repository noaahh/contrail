// Airports near home from OurAirports open data (https://ourairports.com/data/, public domain):
// airports.csv and runways.csv are downloaded on first use, kept in the data directory and
// refreshed monthly; when a refresh fails the old copy is used. Each airport comes out in the
// shape of a hand-written config.json entry (server/config.js), which server/airports.js reads.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FT, NM, R_EARTH as R } from '../core/geo.js';
import { DAY_MS } from '../core/time.js';

export const BASE_URL = 'https://davidmegginson.github.io/ourairports-data/';
export const REFRESH_MS = 30 * DAY_MS;
const RETRY_MS = 6 * 3600000; // after a failed refresh, the old copy is used this long before trying again
// The start of each file's header: a download that doesn't begin with it (an error page) is not kept.
const FILES = { 'airports.csv': '"id","ident","type"', 'runways.csv': '"id","airport_ref","airport_ident"' };
const RAD = Math.PI / 180;
// Asphalt, concrete, bitumen, paved and mixes starting with one of them ("ASPH-G", "CONC-TURF").
const HARD = /^\s*(asp|con|bit|pem|pav|cop|bet|tarmac|macadam|sealed|hard|compos)/i;
// Ranking: distance times this, so a large airport counts as near as a medium one half as far
// away; without scheduled flights (air bases, airfields) it counts double again.
const WEIGHT = { large_airport: 1, medium_airport: 2, small_airport: 4 };
const UNSCHEDULED = 2;
const LANDING_SHARE = 0.6; // runways at least this share of the longest one are landing options

// RFC 4180 CSV: quoted fields may hold commas, line breaks and doubled quotes. Calls onRow(fields)
// for each record; blank lines are skipped.
export function eachCsvRow(text, onRow) {
  const n = text.length;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; // byte order mark
  while (i < n) {
    const row = [];
    for (;;) {
      let field = '';
      if (text[i] === '"') {
        let j = i + 1;
        for (;;) {
          const q = text.indexOf('"', j);
          if (q === -1) { field += text.slice(j); j = n; break; } // unterminated: the rest of the file
          field += text.slice(j, q);
          if (text[q + 1] === '"') { field += '"'; j = q + 2; } else { j = q + 1; break; }
        }
        i = j;
      }
      // An unquoted field, or whatever stray text follows a closing quote.
      let j = i;
      for (let c = text.charCodeAt(j); j < n && c !== 44 && c !== 10 && c !== 13; c = text.charCodeAt(++j));
      row.push(field + text.slice(i, j));
      i = j;
      if (text[i] !== ',') break;
      i++;
    }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (row.length > 1 || row[0] !== '') onRow(row);
  }
}

export function parseCsv(text) {
  const rows = [];
  eachCsvRow(text, (r) => rows.push(r));
  return rows;
}

// Records keyed by the header row.
function eachRecord(text, onRecord) {
  let head = null;
  eachCsvRow(text, (row) => {
    if (!head) { head = row; return; }
    const rec = {};
    for (let k = 0; k < head.length; k++) rec[head[k]] = row[k] ?? '';
    onRecord(rec);
  });
}

// Both CSVs in dir: downloaded when missing or older than maxAgeMs. If a download fails the old
// copy is kept and used for RETRY_MS before the next try; without any copy it throws.
// Returns async (now) => { 'airports.csv': path, 'runways.csv': path }.
export function createAirportData({ dir, maxAgeMs = REFRESH_MS, baseUrl = BASE_URL, fetch = globalThis.fetch, log = console.warn }) {
  let retryAt = 0;
  async function download(name, path) {
    const res = await fetch(baseUrl + name, { headers: { 'User-Agent': 'plane-gazing/1.0' }, signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error(`${baseUrl}${name}: ${res.status}`);
    const text = await res.text();
    if (!text.replace(/^﻿/, '').startsWith(FILES[name])) throw new Error(`${baseUrl}${name}: not the OurAirports CSV`);
    writeFileSync(`${path}.part`, text); // renamed into place whole, so a cut download never replaces a good copy
    renameSync(`${path}.part`, path);
  }
  return async function files(now = Date.now()) {
    mkdirSync(dir, { recursive: true });
    const out = {};
    for (const name of Object.keys(FILES)) {
      const path = join(dir, name), at = existsSync(path) ? statSync(path).mtimeMs : 0;
      if (now - at > maxAgeMs && (!at || now >= retryAt)) {
        try {
          await download(name, path);
        } catch (e) {
          if (!at) throw new Error(`no airport data: ${e.message}`);
          retryAt = now + RETRY_MS;
          log(`airports: ${name} not refreshed (${e.message}), using the copy from ${new Date(at).toISOString().slice(0, 10)}`);
        }
      }
      out[name] = path;
    }
    return out;
  };
}

const num = (s) => (s === '' || s == null ? null : Number.isFinite(+s) ? +s : null);
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// Flat-earth offsets are fine over a runway's length.
function distance(a, b) {
  const x = (b.lon - a.lon) * RAD * R * Math.cos(a.lat * RAD), y = (b.lat - a.lat) * RAD * R;
  return Math.hypot(x, y);
}
function bearing(a, b) {
  const x = (b.lon - a.lon) * Math.cos(a.lat * RAD), y = b.lat - a.lat;
  return (Math.atan2(x, y) / RAD + 360) % 360;
}
function move(p, hdg, m) {
  const h = hdg * RAD;
  return { lat: p.lat + (m * Math.cos(h)) / R / RAD, lon: p.lon + (m * Math.sin(h)) / (R * Math.cos(p.lat * RAD)) / RAD };
}

// The code config.json and METARs use: ICAO where there is one, else the GPS code or OurAirports' ident.
const code = (a) => a.icao_code || a.gps_code || a.ident;

// One airport in the config.json shape, from its airports.csv record and runways.csv records, or
// null without an open, hard-surface runway whose two ends have positions. Per runway end: the
// landing threshold (the end moved along the runway by its displaced threshold) and true heading.
export function buildAirport(a, runways) {
  const ends = [], lengths = new Map(), elevs = [];
  for (const r of runways) {
    if (r.closed === '1' || !HARD.test(r.surface)) continue;
    const le = { lat: num(r.le_latitude_deg), lon: num(r.le_longitude_deg) }, he = { lat: num(r.he_latitude_deg), lon: num(r.he_longitude_deg) };
    if ([le.lat, le.lon, he.lat, he.lon].includes(null) || !r.le_ident || !r.he_ident) continue;
    const length = num(r.length_ft) ?? distance(le, he) / FT;
    for (const [p, from, to] of [['le', le, he], ['he', he, le]]) {
      const id = r[`${p}_ident`].trim();
      if (ends.some((e) => e.id === id)) continue; // a duplicate in the data
      const hdg = num(r[`${p}_heading_degT`]) ?? round(bearing(from, to), 1);
      const t = move(from, hdg, (num(r[`${p}_displaced_threshold_ft`]) ?? 0) * FT);
      ends.push({ id, lat: round(t.lat, 6), lon: round(t.lon, 6), hdg });
      lengths.set(id, length);
      if (num(r[`${p}_elevation_ft`]) != null) elevs.push(num(r[`${p}_elevation_ft`]));
    }
  }
  const elevFt = num(a.elevation_ft) ?? (elevs.length ? Math.round(elevs.reduce((s, e) => s + e, 0) / elevs.length) : null);
  if (!ends.length || elevFt == null) return null;
  const longest = Math.max(...lengths.values());
  return {
    icao: code(a), name: a.name, elevFt, runways: ends,
    landingOptions: ends.filter((e) => lengths.get(e.id) >= LANDING_SHARE * longest).map((e) => e.id),
    concepts: {},
  };
}

// An override from config.json on top of what the data says. One with runways replaces the
// data's; without, it only renames, adds concept names or picks landing runways.
function applyOverride(base, o, warn) {
  if (!base && !(o.runways && o.name && o.elevFt != null)) return warn(`${o.icao} is not in the airport data with an open hard runway; give name, elevFt and runways to add it by hand`), null;
  const ap = { ...base, ...o };
  const ids = new Set(ap.runways.map((r) => r.id));
  let landing = o.landingOptions ?? (o.runways ? [...ids] : base.landingOptions);
  const unknown = landing.filter((id) => !ids.has(id));
  if (unknown.length) warn(`${o.icao}: landingOptions ${unknown.join(', ')} are not runways there (${[...ids].join(', ')})`);
  landing = landing.filter((id) => ids.has(id));
  return { ...ap, landingOptions: landing, concepts: o.concepts ?? {} };
}

// The airports worth showing around location, from the two CSV texts. options (server/config.js):
// { location, maxDistanceNm, types, max, overrides }. Overrides come first, in their order, then
// the rest by distance weighted by size, up to max in all.
export function selectAirports(airportsCsv, runwaysCsv, { location, maxDistanceNm, types, max, overrides = [] }) {
  const warnings = [], warn = (w) => warnings.push(w);
  const wanted = new Map(overrides.map((o) => [o.icao, o]));
  const candidates = new Map(); // airports.csv id -> { rec, dist, override }
  eachRecord(airportsCsv, (a) => {
    const override = [a.icao_code, a.gps_code, a.ident].find((c) => c && wanted.has(c));
    const lat = num(a.latitude_deg), lon = num(a.longitude_deg);
    if (lat == null || lon == null) return;
    const dist = distance(location, { lat, lon });
    if (override || (types.includes(a.type) && dist <= maxDistanceNm * NM)) candidates.set(a.id, { rec: a, dist, override, runways: [] });
  });
  eachRecord(runwaysCsv, (r) => candidates.get(r.airport_ref)?.runways.push(r));

  const found = new Map(), auto = [];
  for (const c of candidates.values()) {
    const ap = buildAirport(c.rec, c.runways);
    if (c.override) { if (ap || !found.has(c.override)) found.set(c.override, ap); }
    else if (ap) auto.push({ ap, score: c.dist * WEIGHT[c.rec.type] * (c.rec.scheduled_service === 'yes' ? 1 : UNSCHEDULED) });
  }
  const pinned = overrides.map((o) => applyOverride(found.get(o.icao), o, warn)).filter(Boolean);
  const taken = new Set(pinned.map((a) => a.icao));
  const rest = auto.sort((a, b) => a.score - b.score).map((x) => x.ap).filter((a) => !taken.has(a.icao));
  return { airports: [...pinned, ...rest].slice(0, Math.max(max, pinned.length)), warnings };
}

// async () => the airports for options, from the cached data in dir (downloaded or refreshed when
// due). The list is only worked out again when the data files change, so it can be polled.
export function autoAirports(options, { dir, fetch, log = console.warn, ...data } = {}) {
  const files = createAirportData({ dir, fetch, log, ...data });
  let stamp = null, airports = null;
  return async function resolve() {
    const paths = await files();
    const now = Object.values(paths).map((p) => statSync(p).mtimeMs).join();
    if (now !== stamp) {
      const read = (name) => readFileSync(paths[name], 'utf8');
      const out = selectAirports(read('airports.csv'), read('runways.csv'), options);
      for (const w of out.warnings) log(`airports: ${w}`);
      airports = out.airports;
      stamp = now;
    }
    return airports;
  };
}
