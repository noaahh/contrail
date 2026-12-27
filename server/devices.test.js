import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { MIGRATIONS, openDb } from './db.js';
import { ALERT_CHOICES, ALERT_RANGES, alertDefaults, createDevices, isQuiet } from './devices.js';

const T1 = 'ab'.repeat(32), T2 = 'cd'.repeat(80), ID = 'phone-0001';
const NEW = { deviceToken: T1, environment: 'sandbox' };
const DEFAULTS = alertDefaults('Europe/Zurich');
const setup = (db = openDb(null)) => createDevices(db, { timeZone: 'Europe/Zurich' });

test('register, change one thing, remove; the answer never holds a token', () => {
  const d = setup();
  const made = d.put(ID, { ...NEW, deviceToken: T1.toUpperCase(), alerts: { enabled: true, types: ['a388'] } });
  assert.equal(made.token, T1);
  assert.deepEqual(d.view(made), { id: ID, environment: 'sandbox', hasDeviceToken: true, hasPushToStartToken: false, hasWebPush: false, alerts: { ...DEFAULTS, enabled: true, types: ['A388'] } });
  d.put(ID, { pushToStartToken: T2 });
  d.put(ID, { alerts: { minElev: 45 } });
  const now = d.get(ID);
  assert.deepEqual([now.token, now.startToken, now.alerts.enabled, now.alerts.minElev], [T1, T2, true, 45]);
  assert.ok(!JSON.stringify(d.view(now)).includes(T1) && !JSON.stringify(d.view(now)).includes(T2));
  assert.equal(d.put(ID, { pushToStartToken: null }).startToken, null);
  d.remove(ID);
  assert.deepEqual(d.list(), []);
});

test('what a new device starts with; quiet hours are in home\'s time unless it says otherwise', () => {
  const d = setup();
  assert.deepEqual(d.put(ID, NEW).alerts, { enabled: false, minElev: 20, leadS: 240, quietHours: { from: '22:00', to: '07:00', timeZone: 'Europe/Zurich' }, types: null, maxPerHour: 2 });
  assert.deepEqual(d.put(ID, { alerts: { quietHours: { from: '23:00', to: '06:00' } } }).alerts.quietHours, { from: '23:00', to: '06:00', timeZone: 'Europe/Zurich' });
  for (const [k, list] of Object.entries(ALERT_CHOICES)) {
    assert.ok(list.includes(DEFAULTS[k]), k);
    for (const v of list) assert.equal(d.put(ID, { alerts: { [k]: v } }).alerts[k], v);
    for (const v of ALERT_RANGES[k]) assert.equal(d.put(ID, { alerts: { [k]: v } }).alerts[k], v);
  }
});

test('a device from before the new defaults keeps what it had', () => {
  const db = openDb(null), d = setup(db), old = { enabled: true, minElev: 30, leadS: 240, quietHours: null, types: null, maxPerHour: 6 };
  d.put(ID, NEW);
  db.run('UPDATE devices SET alerts = ? WHERE id = ?', JSON.stringify(old), ID);
  assert.deepEqual(d.get(ID).alerts, old);
  assert.deepEqual(d.put(ID, { alerts: { leadS: 300 } }).alerts, { ...old, leadS: 300 });
});

test('the pass of an alert, by its id, for a day, also after its device is gone', () => {
  const d = setup(), at = 1_800_000_000_000, pass = { id: 'p1', hex: 'abc123', bestAt: at };
  d.put(ID, NEW);
  d.sent.add(ID, pass, at);
  d.remove(ID);
  assert.deepEqual(d.sent.get('p1', at + 86399999), pass);
  assert.equal(d.sent.get('p1', at + 86400000), null);
  assert.equal(d.sent.get('p2', at), null);
});

test('the same phone under a new id replaces the old one', () => {
  const d = setup();
  d.put(ID, NEW);
  d.put('phone-0002', NEW);
  assert.deepEqual(d.list().map((x) => x.id), ['phone-0002']);
});

test('only the token that died is forgotten', () => {
  const d = setup();
  d.put(ID, { ...NEW, pushToStartToken: T2 });
  d.forget(ID, 'device', T2);
  assert.equal(d.get(ID).token, T1);
  d.forget(ID, 'device', T1);
  assert.deepEqual([d.get(ID).token, d.get(ID).startToken], [null, T2]);
});

test('what is not valid is refused, without repeating a token, and changes nothing', () => {
  const d = setup();
  d.put(ID, NEW);
  const quiet = (q) => ({ alerts: { quietHours: { from: '22:00', to: '07:00', timeZone: 'Europe/Zurich', ...q } } });
  const refused = [
    null, [], { token: T1 }, { deviceToken: 'xyz' }, { deviceToken: 5 }, { deviceToken: null }, { deviceToken: `${T1}../` }, { deviceToken: 'ab'.repeat(300) },
    { pushToStartToken: 'short' }, { environment: 'prod' }, { environment: null }, { alerts: null }, { alerts: { loud: true } }, { alerts: { enabled: 1 } },
    { alerts: { minElev: 91 } }, { alerts: { minElev: '10' } }, { alerts: { leadS: 59 } }, { alerts: { leadS: 90.5 } }, { alerts: { maxPerHour: 0 } },
    { alerts: { types: [] } }, { alerts: { types: ['A320; DROP'] } }, { alerts: { types: 'A320' } }, { alerts: { quietHours: '22-7' } },
    quiet({ from: '24:00' }), quiet({ from: '7:00' }), quiet({ to: '22:00' }), quiet({ timeZone: 'Mars/Olympus' }), quiet({ timeZone: '+02:00' }), quiet({ timeZone: null }), quiet({ days: 1 }),
  ];
  const before = d.get(ID);
  for (const body of refused) {
    assert.throws(() => d.put(ID, body), (e) => e.status === 400 && !e.message.includes(T1), JSON.stringify(body));
  }
  assert.deepEqual(d.get(ID), before);
  assert.throws(() => d.put('x', NEW), { status: 400 });
  assert.throws(() => d.put('phone-0003', { deviceToken: T1 }), { status: 400 }, 'no environment');
  assert.throws(() => d.put('phone-0003', { environment: 'sandbox' }), { status: 400 }, 'no token');
  assert.throws(() => d.sent.setActivityToken(ID, 'x', { token: 'zz' }), { status: 400 });
  assert.equal(d.sent.setActivityToken(ID, 'x', { token: T1 }), false);
});

test('quiet hours across midnight, and within one day', () => {
  const night = { from: '22:00', to: '07:00', timeZone: 'Europe/Zurich' }, at = (s) => Date.parse(s);
  assert.deepEqual(['2026-12-01T21:59:59+01:00', '2026-12-01T22:00:00+01:00', '2026-12-02T00:00:00+01:00', '2026-12-02T06:59:00+01:00', '2026-12-02T07:00:00+01:00'].map((s) => isQuiet(night, at(s))),
    [false, true, true, true, false]);
  const noon = { from: '12:00', to: '13:30', timeZone: 'America/New_York' };
  assert.deepEqual(['2026-12-01T16:59:00Z', '2026-12-01T17:00:00Z', '2026-12-01T18:30:00Z'].map((s) => isQuiet(noon, at(s))), [false, true, false]);
  assert.equal(isQuiet(null, 0), false);
});

test('quiet hours follow the wall clock through both daylight saving changes', () => {
  const q = { from: '22:00', to: '07:00', timeZone: 'Europe/Zurich' };
  // Spring, 29 March 2026: 02:00 becomes 03:00, 07:00 is 05:00 UTC. The night is an hour short.
  assert.deepEqual(['2026-03-28T21:00:00Z', '2026-03-29T00:59:00Z', '2026-03-29T01:00:00Z', '2026-03-29T04:59:00Z', '2026-03-29T05:00:00Z'].map((s) => isQuiet(q, Date.parse(s))),
    [true, true, true, true, false]);
  // Autumn, 25 October 2026: 03:00 becomes 02:00, 07:00 is 06:00 UTC. The night is an hour long.
  assert.deepEqual(['2026-10-24T19:59:00Z', '2026-10-24T20:00:00Z', '2026-10-25T05:59:00Z', '2026-10-25T06:00:00Z'].map((s) => isQuiet(q, Date.parse(s))),
    [false, true, true, false]);
  // A quiet hour that exists twice that night is quiet both times.
  const early = { ...q, from: '02:00', to: '03:00' };
  assert.deepEqual(['2026-10-25T00:30:00Z', '2026-10-25T01:30:00Z', '2026-10-25T02:00:00Z'].map((s) => isQuiet(early, Date.parse(s))), [true, true, false]);
});

test('a database from before the alerts gains the tables and keeps its rows', () => {
  const dir = mkdtempSync(join(tmpdir(), 'contrail-devices-')), before = 3;
  const old = new Database(join(dir, 'plane-gazing.sqlite'));
  for (const m of MIGRATIONS.slice(0, before)) old.exec(m);
  old.exec(`PRAGMA user_version = ${before}; INSERT INTO sightings (id, hex, at) VALUES ('s1', 'abc123', 5)`);
  old.close();
  const db = openDb(dir), d = createDevices(db);
  assert.equal(db.get('PRAGMA user_version').user_version, MIGRATIONS.length);
  assert.equal(db.get('SELECT hex FROM sightings').hex, 'abc123');
  d.put(ID, NEW);
  db.close();
  const again = openDb(dir);
  assert.equal(createDevices(again).get(ID).token, T1);
  again.close();
});

test('a web push subscription: alone or beside a token, moved to a new id, and forgotten', () => {
  const d = setup(), sub = (n) => ({ endpoint: `https://web.push.apple.com/${n}`, keys: { p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: 'BTBZMqHH6r4Tts7J_aSIgg' } });
  const a = sub('secret'), made = d.put(ID, { webPush: a });
  assert.deepEqual(d.view(made), { id: ID, environment: null, hasDeviceToken: false, hasPushToStartToken: false, hasWebPush: true, alerts: DEFAULTS });
  assert.throws(() => d.put(ID, { deviceToken: T1 }), { status: 400 }, 'a token needs an environment');
  assert.throws(() => d.put(ID, { webPush: { ...a, endpoint: 'https://intranet.example/' } }), { status: 400 });
  d.put(ID, NEW);
  assert.deepEqual([d.get(ID).token, d.get(ID).web.endpoint], [T1, a.endpoint]);
  d.put('phone-0002', { webPush: a });
  assert.deepEqual(d.list().map((x) => x.id), ['phone-0002']);
  const { web } = d.get('phone-0002');
  d.put('phone-0002', { webPush: sub('newer') });
  d.forget('phone-0002', 'web', web);
  assert.ok(d.get('phone-0002').web, 'a newer one stays');
  d.forget('phone-0002', 'web', d.get('phone-0002').web);
  assert.equal(d.get('phone-0002').web, null);
});
