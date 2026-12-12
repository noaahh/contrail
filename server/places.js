// Where the logbook's airports are: positions for the codes in its routes ('ZRH → LHR'), from the
// OurAirports airports.csv that server/ourairports.js downloads and keeps in the data directory.
// Route ends are named by IATA code, else ICAO (server/lookup.js), so both are indexed.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { eachCsvRow } from './ourairports.js';

const CODE = /^[A-Z0-9]{3,4}$/;
export const MAX_CODES = 500;

// Map code -> { name, city, lat, lon } from the airports.csv text. Closed airports are left out,
// and the first airport listed keeps a code that appears twice.
export function placeIndex(csv) {
  const index = new Map();
  let col = null;
  eachCsvRow(csv, (row) => {
    if (!col) { col = Object.fromEntries(row.map((k, i) => [k, i])); return; }
    const get = (k) => row[col[k]] ?? '';
    const lat = Number.parseFloat(get('latitude_deg')), lon = Number.parseFloat(get('longitude_deg'));
    if (get('type') === 'closed' || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const place = { name: get('name') || null, city: get('municipality') || null, lat, lon };
    for (const code of [get('iata_code'), get('icao_code')]) if (code && !index.has(code)) index.set(code, place);
  });
  return index;
}

// The codes in a ?codes=ZRH,LHR query: upper case, well formed, distinct, at most MAX_CODES.
export const parseCodes = (query) => [...new Set(String(query ?? '').toUpperCase().split(',').map((c) => c.trim()).filter((c) => CODE.test(c)))].slice(0, MAX_CODES);

// Reuse automatic airport discovery's local file. Opening the logbook never starts a download.
export function createPlaces({ dir }) {
  const path = join(dir, 'airports.csv');
  let stamp = null, index = new Map();
  return function places(codes) {
    if (!codes.length) return {};
    const at = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (at == null) return {};
    if (at !== stamp) { index = placeIndex(readFileSync(path, 'utf8')); stamp = at; }
    return Object.fromEntries(codes.filter((c) => index.has(c)).map((c) => [c, index.get(c)]));
  };
}
