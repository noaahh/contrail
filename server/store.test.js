import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dayOf } from '../core/time.js';
import { openStore } from './store.js';
import { MIGRATIONS } from './db.js';

const DAY = 86400000;
const NOW = new Date(2027, 4, 20, 15, 30).getTime(); // local time: days and hours are the server's
let n = 0;
const pass = (extra) => {
  const at = extra.at ?? NOW;
  return {
    hex: `a${n++}`, callsign: 'SWR8', registration: null, type: 'A320', model: 'Airbus A320', origin: 'ZRH', destination: 'LHR',
    airline: 'Swiss', dist: 2000, elev: 40, maxElev: 41, alt: 3000, bearing: 90, src: 'adsb.lol', own: false,
    firstAt: at - 60000, lastAt: at + 60000, ...extra, at,
  };
};

test('history: newest first, since and limit', () => {
  const s = openStore(null);
  for (let i = 0; i < 5; i++) s.recordPass(pass({ at: NOW - i * 3600000, callsign: `C${i}` }));
  assert.deepEqual(s.history().map((p) => p.callsign), ['C0', 'C1', 'C2', 'C3', 'C4']);
  assert.deepEqual(s.history({ limit: 2 }).map((p) => p.callsign), ['C0', 'C1']);
  assert.deepEqual(s.history({ since: NOW - 2.5 * 3600000 }).map((p) => p.callsign), ['C0', 'C1', 'C2']);
  assert.deepEqual(s.history({ since: NOW - 3 * 3600000, until: NOW - 3600000, limit: 1 }).map((p) => p.callsign), ['C2']);
  const [p] = s.history();
  assert.deepEqual(Object.keys(p).sort(), ['airline', 'alt', 'at', 'bearing', 'callsign', 'destination', 'dist', 'elev', 'firstAt',
    'hex', 'lastAt', 'maxElev', 'model', 'origin', 'own', 'registration', 'src', 'type'].sort());
  assert.equal(p.own, false);
  assert.equal(s.countDay(dayOf(NOW)), 5 - [1, 2, 3, 4].filter((i) => dayOf(NOW - i * 3600000) !== dayOf(NOW)).length);
  s.close();
});

test('the same aircraft again within the quiet time is merged, later it is a new pass', () => {
  const s = openStore(null);
  s.recordPass(pass({ hex: 'abc', at: NOW, dist: 3000 }));
  s.recordPass(pass({ hex: 'abc', at: NOW + 120000, firstAt: NOW + 90000, dist: 1000, maxElev: 70 })); // continues it
  s.recordPass(pass({ hex: 'abc', at: NOW + 3600000 })); // an hour later: back again
  const rows = s.history();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].dist, 1000);
  assert.equal(rows[1].maxElev, 70);
  assert.equal(rows[1].at, NOW + 120000);
  s.close();
});

test('stats: per day, top and rarest types, airlines, first-timers, busiest hours', () => {
  const s = openStore(null);
  const old = NOW - 20 * DAY;
  s.recordPass(pass({ at: old, type: 'A320', registration: 'HB-AAA' }));
  s.recordPass(pass({ at: old + 1000, type: 'B77W', registration: 'HB-OLD', airline: 'Swiss' }));
  for (let i = 0; i < 3; i++) s.recordPass(pass({ at: NOW - i * 1000, type: 'A320', registration: 'HB-AAA', airline: 'Swiss' }));
  s.recordPass(pass({ at: NOW - DAY, type: 'A388', model: 'Airbus A380', registration: 'A6-EUA', airline: 'Emirates' }));
  s.recordPass(pass({ at: NOW - 2 * DAY, type: 'C172', registration: 'HB-CEZ', airline: null }));
  const st = s.stats(NOW);
  assert.equal(st.totals.passes, 7);
  assert.equal(st.totals.types, 4);
  assert.equal(st.totals.today, 3);
  assert.deepEqual(st.perDay.map((d) => d.n), [2, 1, 1, 3]);
  assert.equal(st.perDay.at(-1).day, dayOf(NOW));
  assert.deepEqual(st.topTypes[0], { type: 'A320', model: 'Airbus A320', n: 4 });
  assert.deepEqual(st.topAirlines.map((a) => [a.airline, a.n]), [['Swiss', 5], ['Emirates', 1]]);
  assert.deepEqual(st.newTypes.map((t) => t.type), ['A388', 'C172']); // A320 and B77W were seen 20 days ago
  assert.deepEqual(st.newRegistrations.map((r) => r.registration), ['A6-EUA', 'HB-CEZ']);
  assert.deepEqual(st.rarestTypes.slice(0, 3).map((t) => t.type), ['A388', 'C172', 'B77W']);
  assert.deepEqual(st.busiestHours.find((h) => h.hour === 15), { hour: 15, n: 7 });
  assert.deepEqual(st.types.map((t) => [t.type, t.n]), [['A320', 4], ['A388', 1], ['B77W', 1], ['C172', 1]]);
  assert.deepEqual(st.types[0], { type: 'A320', model: 'Airbus A320', n: 4, first: old, last: NOW });
  s.close();
});

test('the history queries use the indexes', () => {
  const s = openStore(null);
  const plan = (sql, ...args) => s.db.all(`EXPLAIN QUERY PLAN ${sql}`, ...args).map((r) => r.detail).join(' | ');
  assert.match(plan('SELECT * FROM passes WHERE at >= ? ORDER BY at DESC LIMIT 50', 0), /USING INDEX passes_at/);
  assert.match(plan('SELECT day, count(*) FROM passes WHERE day >= ? GROUP BY day', '2027-01-01'), /passes_day/);
  assert.match(plan('SELECT type, count(*) FROM passes WHERE type IS NOT NULL GROUP BY type'), /passes_type/);
  assert.match(plan('SELECT id FROM passes WHERE hex = ? AND last_at >= ?', 'abc', 0), /passes_hex/);
  s.close();
});

test('sightings: idempotent marks, one encounter kept once, undo takes back only that sighting', () => {
  const s = openStore(null), HOUR = 3600000;
  const mark = (e) => s.sightings.mark(e, NOW + DAY); // NOW is in the future
  const first = mark({ id: 'a1', hex: 'ABC123', callsign: 'SWR8 ', type: 'A320', origin: 'ZRH', destination: 'LHR', originCity: 'Zurich', at: NOW - DAY });
  assert.deepEqual(first, { id: 'a1', hex: 'abc123', at: NOW - DAY, callsign: 'SWR8', registration: null, type: 'A320', aircraft: null, airline: null,
    origin: 'ZRH', destination: 'LHR', originCity: 'Zurich', destinationCity: null, leg: 'ZRH → LHR' });
  assert.deepEqual(mark({ id: 'a1', hex: 'abc123', callsign: 'CHANGED', at: NOW }), first); // a retry
  assert.equal(mark({ id: 'b2', hex: 'abc123', callsign: 'SWR8', at: NOW - DAY + 60000 }).id, 'a1'); // same encounter, other phone
  assert.equal(mark({ id: 'c3', hex: 'abc123', callsign: 'SWR8', at: NOW }).id, 'c3'); // the next day: a new sighting
  assert.equal(mark({ id: 'd4', hex: 'abc123', callsign: 'SWR9', at: NOW + 10 * 60000 }).id, 'd4'); // another flight
  assert.equal(mark({ id: 'e5', hex: 'abc123', at: NOW + 2 * HOUR }).id, 'e5');
  for (const bad of [{ id: 'x', hex: 'not hex!' }, { id: 'no spaces', hex: 'abc' }, { hex: 'abc' }, null]) assert.equal(mark(bad), null);
  assert.equal(s.sightings.mark({ id: 'f6', hex: 'def', at: NOW + 7 * DAY }, NOW).at, NOW); // a clock far ahead: now instead
  s.sightings.unmark('f6');
  assert.deepEqual(s.sightings.list().map((e) => e.id), ['e5', 'd4', 'c3', 'a1']);
  assert.equal(s.sightings.unmark('d4'), true);
  assert.equal(s.sightings.unmark('d4'), false); // already gone, nothing else touched
  assert.deepEqual(s.sightings.list('ABC123').map((e) => e.id), ['e5', 'c3', 'a1']);
  // The API before sightings: one per aircraft, the latest.
  assert.equal(s.sightings.importOld({ hex: 'abc123', callsign: 'OLD', at: 1 }), true);
  assert.equal(s.sightings.importOld({ hex: 'ABC123', callsign: 'OLD', at: 1 }), false); // sent twice, kept once
  assert.deepEqual(s.sightings.latest().map((e) => e.id), ['e5']);
  assert.equal(s.sightings.unmarkLatest('abc123'), true);
  assert.deepEqual(s.sightings.list().map((e) => e.id), ['c3', 'a1', 'seen-abc123']);
  s.close();
});

test('the place of a sighting: checked, rounded, the first known one kept, and gone for good once removed', () => {
  const s = openStore(null), { mark, removePlace, list } = s.sightings, HOUR = 3600000;
  const away = { kind: 'away', lat: 46.204391, lon: 6.143158 }, e = { hex: 'abc123', callsign: 'SWR8', at: NOW };
  assert.equal('place' in mark({ ...e, id: 'a1' }, NOW), false, 'an older client');
  assert.deepEqual(mark({ ...e, id: 'b2', place: { ...away, note: 'x' } }, NOW).place, { kind: 'away', lat: 46.204, lon: 6.143 }, 'the same encounter, now with a place');
  assert.deepEqual(mark({ ...e, id: 'a1', place: { kind: 'home' } }, NOW).place, { kind: 'away', lat: 46.204, lon: 6.143 }, 'the first stays');
  assert.deepEqual(mark({ ...e, id: 'a1' }, NOW).place, { kind: 'away', lat: 46.204, lon: 6.143 }, 'and is not erased');
  assert.equal(JSON.stringify(s.db.all('SELECT * FROM sightings')).includes('46.2043'), false);

  assert.deepEqual([removePlace('a1'), removePlace('a1'), removePlace('b2')], [true, true, false]);
  for (const id of ['a1', 'b2']) assert.equal('place' in mark({ ...e, id, place: away }, NOW), false, id);
  assert.deepEqual(list().map((x) => [x.id, 'place' in x]), [['a1', false]]);
  // Removed before it was ever there: also remembered.
  mark({ ...e, id: 'c3', at: NOW - 5 * HOUR }, NOW);
  removePlace('c3');
  assert.equal('place' in mark({ ...e, id: 'c3', at: NOW - 5 * HOUR, place: away }, NOW), false);
  // One that is none does not cost the sighting.
  const odd = mark({ ...e, id: 'd4', at: NOW - 9 * HOUR, place: { kind: 'away', lat: 460, lon: 6 } }, NOW);
  assert.deepEqual([odd.id, 'place' in odd], ['d4', false]);
  s.close();
});

test('visits: how often an aircraft passed over home', () => {
  const s = openStore(null);
  s.recordPass(pass({ hex: 'v1', at: NOW - 3 * DAY }));
  s.recordPass(pass({ hex: 'v1', at: NOW }));
  assert.deepEqual(s.visitsOf('V1'), { count: 2, first: NOW - 3 * DAY, last: NOW });
  assert.deepEqual(s.visitsOf('none'), { count: 0, first: null, last: null });
  s.close();
});

test('migration: the old one-per-aircraft logbook becomes sightings, in one transaction', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'plane-gazing-migrate-'));
  const { Database } = await import('bun:sqlite');
  const old = new Database(join(dir, 'plane-gazing.sqlite'));
  old.exec(MIGRATIONS[0]); old.exec(MIGRATIONS[1]); old.exec('PRAGMA user_version = 2');
  old.exec(`INSERT INTO seen (hex, at, callsign, type, leg) VALUES ('abc123', 5, 'SWR8', 'A320', 'ZRH → JFK'), ('def456', 6, NULL, NULL, 'odd')`);
  old.close();
  const s = openStore(dir);
  assert.deepEqual(s.sightings.list().map((e) => [e.id, e.hex, e.at, e.callsign, e.origin, e.destination, e.leg]),
    [['seen-def456', 'def456', 6, null, null, null, 'odd'], ['seen-abc123', 'abc123', 5, 'SWR8', 'ZRH', 'JFK', 'ZRH → JFK']]);
  assert.ok(s.sightings.list().every((e) => !('place' in e)), 'none is guessed');
  assert.equal(s.db.get('SELECT count(*) AS n FROM seen').n, 2); // kept as it was
  s.close();
  // A migration that fails leaves the database as it was.
  const dir2 = mkdtempSync(join(tmpdir(), 'plane-gazing-migrate-'));
  const broken = new Database(join(dir2, 'plane-gazing.sqlite'));
  broken.exec(MIGRATIONS[0]); broken.exec('PRAGMA user_version = 1');
  broken.exec('CREATE TABLE sightings (x)'); // in the way of migration 3, after 2 runs
  broken.close();
  assert.throws(() => openStore(dir2));
  const after = new Database(join(dir2, 'plane-gazing.sqlite'));
  assert.equal(after.query('PRAGMA user_version').get().user_version, 2); // migration 2 went in, 3 rolled back
  assert.deepEqual(after.query("SELECT name FROM pragma_table_info('sightings')").all().map((r) => r.name), ['x']);
  after.close();
});

test('coverage and the daily summary survive a restart; migrations run once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plane-gazing-store-'));
  const a = openStore(dir);
  a.saveCoverage('garden', [100, 0, 300]);
  a.saveCoverage('garden', [50, 200, 0]);
  a.heard(['x', 'y'], false, 0, NOW);
  a.heard(['x', 'z'], false, 0, NOW); // x counted once
  a.heard(['x'], true, 123000, NOW);
  a.recordPass(pass({}));
  a.close();
  const b = openStore(dir);
  assert.equal(b.db.get('PRAGMA user_version').user_version > 0, true);
  assert.deepEqual(b.loadCoverage(), { garden: [100, 200, 300] });
  assert.deepEqual(b.stats(NOW).days, [{ day: dayOf(NOW), heard: 3, ownHeard: 1, maxRange: 123000 }]);
  assert.equal(b.history().length, 1);
  b.prune(null, NOW + 3 * DAY);
  assert.deepEqual(b.heardToday(NOW), []); // only needed to count today
  assert.equal(b.history().length, 1); // kept forever by default
  b.prune(1, NOW + 3 * DAY);
  assert.equal(b.history().length, 0);
  b.close();
});

test('legacy aircraft with a tilde survive import', () => {
  const s = openStore(null);
  assert.ok(s.sightings.importOld({ hex: '~abc123' }));
  assert.equal(s.sightings.list()[0].hex, '~abc123');
  s.close();
});
