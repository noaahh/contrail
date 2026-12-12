import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dayOf, openStore } from './store.js';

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

test('seen logbook: mark, unmark, import keeps existing entries', () => {
  const s = openStore(null);
  assert.equal(s.seen.mark({ hex: 'ABC123', callsign: 'SWR8', type: 'A320', at: NOW }), true);
  assert.equal(s.seen.mark({ hex: 'not hex!' }), false);
  assert.deepEqual(s.seen.list(), [{ hex: 'abc123', at: NOW, callsign: 'SWR8', registration: null, type: 'A320', aircraft: null, airline: null, leg: null }]);
  assert.equal(s.seen.mark({ hex: 'abc123', callsign: 'OLD', at: 1 }, false), false); // import: already there
  assert.equal(s.seen.list()[0].callsign, 'SWR8');
  assert.equal(s.seen.unmark('abc123'), true);
  assert.deepEqual(s.seen.list(), []);
  s.close();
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
