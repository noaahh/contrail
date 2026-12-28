// SQLite in the data directory: bun:sqlite under Bun (`bun start`, `bun run dev`), node:sqlite
// when Vite runs under Node. Both are built in, so no dependency. Only the small common subset
// is used: exec, and prepared statements with positional parameters.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError } from './config.js';

// The specifiers are variables so Vite's config bundler leaves them alone.
const BUN_SQLITE = 'bun:sqlite', NODE_SQLITE = 'node:sqlite';
const driver = process.versions.bun
  ? (await import(/* @vite-ignore */ BUN_SQLITE)).Database
  : (await import(/* @vite-ignore */ NODE_SQLITE)).DatabaseSync;

// Append only: each entry runs once, in order, and bumps PRAGMA user_version.
const MIGRATIONS = [
  `CREATE TABLE lookups (
     kind TEXT NOT NULL, key TEXT NOT NULL, status TEXT NOT NULL, data TEXT,
     at INTEGER NOT NULL, retry_at INTEGER, tries INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (kind, key)) WITHOUT ROWID;`,
  `CREATE TABLE IF NOT EXISTS passes (
     id INTEGER PRIMARY KEY, at INTEGER NOT NULL, day TEXT NOT NULL, hour INTEGER NOT NULL,
     first_at INTEGER NOT NULL, last_at INTEGER NOT NULL,
     hex TEXT NOT NULL, callsign TEXT, registration TEXT, type TEXT, model TEXT,
     origin TEXT, destination TEXT, airline TEXT,
     dist REAL NOT NULL, elev REAL NOT NULL, max_elev REAL NOT NULL, alt REAL NOT NULL, bearing REAL NOT NULL,
     src TEXT, own INTEGER NOT NULL DEFAULT 0);
   CREATE INDEX IF NOT EXISTS passes_at ON passes (at);
   CREATE INDEX IF NOT EXISTS passes_hex ON passes (hex, last_at);
   CREATE INDEX IF NOT EXISTS passes_day ON passes (day);
   CREATE INDEX IF NOT EXISTS passes_hour ON passes (hour);
   CREATE INDEX IF NOT EXISTS passes_type ON passes (type, at);
   CREATE INDEX IF NOT EXISTS passes_reg ON passes (registration, at);
   CREATE INDEX IF NOT EXISTS passes_airline ON passes (airline);
   CREATE INDEX IF NOT EXISTS passes_callsign ON passes (callsign, at);
   CREATE TABLE IF NOT EXISTS seen (
     hex TEXT PRIMARY KEY, at INTEGER NOT NULL, callsign TEXT, registration TEXT, type TEXT,
     aircraft TEXT, airline TEXT, leg TEXT);
   CREATE TABLE IF NOT EXISTS coverage (src TEXT NOT NULL, sector INTEGER NOT NULL, dist REAL NOT NULL, PRIMARY KEY (src, sector)) WITHOUT ROWID;
   CREATE TABLE IF NOT EXISTS daily (day TEXT PRIMARY KEY, heard INTEGER NOT NULL DEFAULT 0, own_heard INTEGER NOT NULL DEFAULT 0, max_range REAL NOT NULL DEFAULT 0);
   CREATE TABLE IF NOT EXISTS day_hex (day TEXT NOT NULL, hex TEXT NOT NULL, own INTEGER NOT NULL, PRIMARY KEY (day, hex, own)) WITHOUT ROWID;`,
  // Every sighting, not one per aircraft. The old one-per-aircraft rows come along as sightings
  // with the id 'seen-<hex>'. The seen table stays as it was: a backup, and what an older build reads.
  `CREATE TABLE sightings (
     id TEXT PRIMARY KEY, hex TEXT NOT NULL, at INTEGER NOT NULL,
     callsign TEXT, registration TEXT, type TEXT, aircraft TEXT, airline TEXT,
     origin TEXT, destination TEXT, origin_city TEXT, destination_city TEXT, leg TEXT);
   CREATE INDEX sightings_hex ON sightings (hex, at);
   CREATE INDEX sightings_at ON sightings (at);
   INSERT INTO sightings (id, hex, at, callsign, registration, type, aircraft, airline, leg, origin, destination)
     SELECT 'seen-' || hex, hex, at, callsign, registration, type, aircraft, airline, leg,
       CASE WHEN instr(leg, ' → ') > 1 THEN substr(leg, 1, instr(leg, ' → ') - 1) END,
       CASE WHEN instr(leg, ' → ') > 1 THEN nullif(substr(leg, instr(leg, ' → ') + 3), '') END
     FROM seen;`,
  // Phones that want alerts (server/devices.js) and the alerts of the last day.
  `CREATE TABLE devices (
     id TEXT PRIMARY KEY, environment TEXT NOT NULL, token TEXT, start_token TEXT, alerts TEXT NOT NULL,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
   CREATE TABLE alerts (
     id TEXT PRIMARY KEY, device_id TEXT NOT NULL, hex TEXT NOT NULL, at INTEGER NOT NULL, best_at INTEGER NOT NULL,
     pass TEXT NOT NULL, activity_token TEXT, updated_at INTEGER, ended_at INTEGER);
   CREATE INDEX alerts_device ON alerts (device_id, at);`,
  // A browser's web push subscription, as JSON (server/web-push.js). Such a device has no Apple
  // environment: ''.
  `ALTER TABLE devices ADD COLUMN web TEXT;`,
  // Where you stood, as JSON (core/seen-place.js). NULL: not known. '': taken off, and stays off.
  `ALTER TABLE sightings ADD COLUMN place TEXT;`,
];
export { MIGRATIONS };

// dir: the data directory, created if missing; null keeps everything in memory (tests). file, migrations: the main
// database, or another one next to it (server/station.js).
// simulated: made-up planes (bench/receiver.js). Such a database is marked as one, and neither kind opens the other.
const SIMULATED = 0x51a1;
export function openDb(dir, { simulated = false, file = 'plane-gazing.sqlite', migrations = MIGRATIONS } = {}) {
  let path = ':memory:';
  if (dir) {
    mkdirSync(dir, { recursive: true });
    path = join(dir, file);
  }
  const raw = new driver(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 2000;');
  const statements = new Map();
  const q = (sql) => {
    if (!statements.has(sql)) statements.set(sql, raw.prepare(sql));
    return statements.get(sql);
  };
  const db = {
    path,
    exec: (sql) => raw.exec(sql),
    all: (sql, ...args) => q(sql).all(...args),
    get: (sql, ...args) => q(sql).get(...args) ?? null,
    run: (sql, ...args) => q(sql).run(...args),
    tx(fn) {
      raw.exec('BEGIN');
      try { const out = fn(); raw.exec('COMMIT'); return out; } catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close() { statements.clear(); raw.close(); },
  };
  const version = db.get('PRAGMA user_version').user_version;
  if (simulated && version === 0) raw.exec(`PRAGMA application_id = ${SIMULATED}`);
  if (simulated !== (db.get('PRAGMA application_id').application_id === SIMULATED)) {
    db.close();
    throw new ConfigError(simulated ? `${path} holds real data: give simulated sources a "dataDir" of their own` : `${path} holds simulated data: it cannot be used with real sources`);
  }
  for (let v = version; v < migrations.length; v++) db.tx(() => {
    raw.exec(migrations[v]);
    raw.exec(`PRAGMA user_version = ${v + 1}`);
  });
  return db;
}
