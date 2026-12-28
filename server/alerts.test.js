import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createECDH } from 'node:crypto';
import { createAlerts } from './alerts.js';
import { createDevices } from './devices.js';
import { openDb } from './db.js';

const T0 = 1_800_000_000_000, MIN = 60000, TOKEN = 'ab'.repeat(32), START = 'cd'.repeat(40), ACT = 'ef'.repeat(40);
const row = (more = {}, w = {}) => ({
  hex: 'abc123', name: 'Swiss A220', callsign: 'SWR8', type: 'BCS3', registration: 'HB-JCA', aircraft: null, airline: 'Swiss', dest: 'New York',
  origin: 'ZRH', destination: 'JFK', from: 180, dist: 1000, alt: 9000, sunlit: false, turning: false, ...more,
  ...(w && { window: { start: 200, best: 260, end: 320, elevation: 70, bearing: 90, startElevation: 20, startBearing: 135, ...w } }),
});

// The sky and the sender, played by the test. Everything sent lands in `out`.
function setup({ sender = true, devices: list = [{}], log = [], stats = null } = {}) {
  const devices = createDevices(openDb(null)), sky = { rows: [], unsettled: new Set(), horizon: 'ready', asked: 0 }, out = [];
  let reply = { ok: true, dead: false, reason: null };
  list.forEach((alerts, i) => devices.put(`phone-000${i}`, { deviceToken: `${i}0`.repeat(32), environment: 'sandbox', alerts: { enabled: true, quietHours: null, maxPerHour: 6, ...alerts } }));
  const say = (kind) => async (device, token, pass, ...rest) => { out.push({ kind, device: device.id, token, pass, ended: rest.length > 1 ? rest[0] : undefined }); return reply; };
  const alerts = createAlerts({
    devices, log: () => log, stats: () => stats, timeZone: 'Europe/Zurich', apns: sender ? { alert: say('alert'), startActivity: say('start'), updateActivity: say('update'), endActivity: say('end'), close() {} } : null,
    overhead: { passes: (now, minElev) => { sky.asked++; return sky.rows.map((r) => (r.window?.elevation < minElev ? { ...r, window: undefined } : r)); }, settled: (hex) => !sky.unsettled.has(hex), horizon: () => sky.horizon },
  });
  const tick = async (now, ...rows) => { sky.rows = rows; out.length = 0; alerts.tick(now); await alerts.idle(); return out.map((o) => o.kind); };
  return { devices, sky, out, alerts, tick, answer: (r) => { reply = r; } };
}

test('an alert goes out once the window opens within the lead time, with the pass in absolute times', async () => {
  const s = setup();
  assert.deepEqual(await s.tick(T0, row({}, { start: 241, best: 300, end: 360 })), []);
  assert.deepEqual(await s.tick(T0 + 1000, row({}, { start: 240, best: 299, end: 359 })), ['alert']);
  const { pass } = s.out[0];
  assert.deepEqual([pass.startAt, pass.bestAt, pass.endAt, pass.bearing, pass.elevation, pass.startBearing, pass.startElevation], [T0 + 241000, T0 + 300000, T0 + 360000, 90, 70, 135, 20]);
  const early = setup({ devices: [{ leadS: 600 }] });
  assert.deepEqual(await early.tick(T0, row({}, { start: 590, best: 650, end: 700 })), ['alert']);
});

test('no alert once it is in sight, too low, of another type, without a window, or while the hills load', async () => {
  const s = setup({ devices: [{ minElev: 45, types: ['A388'] }] }), big = { type: 'A388' };
  assert.deepEqual(await s.tick(T0, row(big, { start: 0, best: 60 })), []);
  assert.deepEqual(await s.tick(T0, row(big, { elevation: 44.9 })), []);
  assert.deepEqual(await s.tick(T0, row(), row({ type: null })), []);
  assert.deepEqual(await s.tick(T0, row(big, null)), []);
  s.sky.horizon = 'loading';
  assert.deepEqual(await s.tick(T0, row(big)), []);
  s.sky.horizon = 'flat';
  assert.deepEqual(await s.tick(T0, row(big)), ['alert']);
});

test('never for a turning plane, nor for one not yet known to fly straight', async () => {
  const s = setup();
  assert.deepEqual(await s.tick(T0, row({ turning: true })), []);
  s.sky.unsettled.add('abc123');
  assert.deepEqual(await s.tick(T0, row()), []);
  s.sky.unsettled.clear();
  assert.deepEqual(await s.tick(T0, row()), ['alert']);
});

test('once per pass and device, also after a restart; a later pass counts again', async () => {
  const s = setup({ devices: [{}, {}] });
  assert.deepEqual(await s.tick(T0, row()), ['alert', 'alert']);
  assert.deepEqual(new Set(s.out.map((o) => o.device)).size, 2);
  assert.deepEqual(await s.tick(T0 + 5000, row()), []);
  assert.deepEqual(await s.tick(T0 + 20 * MIN, row()), [], 'circling back');
  const later = createAlerts({ devices: s.devices, overhead: { passes: () => [row()], settled: () => true, horizon: () => 'ready' },
    apns: { alert: () => assert.fail('sent twice'), close() {} } });
  later.tick(T0 + 6000);
  assert.deepEqual(await s.tick(T0 + 40 * MIN, row()), ['alert', 'alert']);
});

test('not for a pass already in the logbook, whichever phone marked it; a sighting of another day is a reason', async () => {
  const marked = (at, more) => ({ id: 's', hex: 'abc123', callsign: 'SWR8', at, ...more });
  assert.deepEqual(await setup({ log: [marked(T0 - 10 * MIN)] }).tick(T0, row()), []);
  assert.deepEqual(await setup({ log: [marked(T0 - 10 * MIN, { callsign: 'SWR9' })] }).tick(T0, row()), ['alert'], 'another flight');
  const before = setup({ log: [marked(T0 - 48 * 60 * MIN)] });
  assert.deepEqual(await before.tick(T0, row()), ['alert']);
  assert.equal(before.out[0].pass.reason, 'again');
});

test('one reason, the strongest, from the shared recommendations; none is fine', async () => {
  const stats = { totals: { passes: 120 }, types: [{ type: 'A320', n: 119 }, { type: 'A388', n: 1 }] };
  const log = ['A320', 'B789', 'A359'].map((type, i) => ({ id: `${i}`, hex: `${i}`, type, at: 1 }));
  const reason = async (r, opts) => { const s = setup(opts); await s.tick(T0, r); return s.out[0].pass.reason; };
  assert.equal(await reason(row({ type: 'A388' }), { stats, log }), 'rare');
  assert.equal(await reason(row(), { log }), 'new');
  assert.equal(await reason(row({ type: 'A320', sunlit: true }, { elevation: 88 }), { stats, log }), null, 'sunlight and height are not said');
});

test('at most so many per hour', async () => {
  const s = setup({ devices: [{ maxPerHour: 2 }] });
  assert.deepEqual(await s.tick(T0, row(), row({ hex: 'b' }), row({ hex: 'c' })), ['alert', 'alert']);
  assert.deepEqual(await s.tick(T0 + 59 * MIN, row({ hex: 'd' })), []);
  assert.deepEqual(await s.tick(T0 + 60 * MIN, row({ hex: 'd' })), ['alert']);
});

test('home is watched only while a phone with alerts is outside its quiet hours', async () => {
  const night = Date.parse('2026-12-01T23:00:00+01:00'), day = Date.parse('2026-12-01T12:00:00+01:00');
  const quietHours = { from: '22:00', to: '07:00', timeZone: 'Europe/Zurich' };
  const s = setup({ devices: [{ quietHours }] });
  assert.deepEqual([s.alerts.watching(day), s.alerts.watching(night)], [true, false]);
  assert.deepEqual(await s.tick(night, row()), []);
  assert.equal(s.sky.asked, 0, 'not even predicted');
  assert.deepEqual(await s.tick(day, row()), ['alert']);
  s.devices.put('phone-0000', { alerts: { enabled: false } });
  assert.equal(s.alerts.watching(day), false);
  const off = setup({ sender: false });
  assert.equal(off.alerts.watching(day), false);
  assert.deepEqual(await off.tick(day, row()), []);
  assert.equal(off.sky.asked, 0);
});

test('a dead token is removed, and with it the last reason to watch', async () => {
  const s = setup();
  s.answer({ ok: false, dead: true, reason: 'Unregistered' });
  await s.tick(T0, row());
  assert.equal(s.devices.get('phone-0000').token, null);
  assert.equal(s.alerts.watching(T0), false);
  assert.deepEqual(await s.tick(T0, row({ hex: 'b' })), []);
});

// A Live Activity started at T0 for a window from +200 to +320 s, best at +260 s.
async function running() {
  const s = setup({ devices: [{ minElev: 30 }] });
  s.devices.put('phone-0000', { pushToStartToken: START });
  assert.deepEqual(await s.tick(T0, row()), ['alert', 'start']);
  assert.equal(s.out[1].token, START);
  const { id } = s.out[1].pass;
  assert.equal(s.out[0].pass.id, id);
  const at = (sec, r) => s.tick(T0 + sec * 1000, ...(r ? [r] : []));
  // The same absolute prediction, seen `sec` later, moved by `by` seconds.
  const seen = (sec, by = 0, w = {}) => at(sec, row({}, { start: Math.max(0, 200 + by - sec), best: Math.max(0, 260 + by - sec), end: 320 + by - sec, ...w }));
  return { ...s, id, at, seen, token: () => assert.equal(s.devices.sent.setActivityToken('phone-0000', id, { token: ACT }), true) };
}

test('a Live Activity hears of a real shift in time or direction, and of little else', async () => {
  const s = await running();
  assert.deepEqual(await s.seen(5, 60), [], 'no token yet');
  s.token();
  assert.deepEqual(await s.seen(10), []);
  assert.deepEqual(await s.seen(20, 29), []);
  assert.deepEqual(await s.seen(30, 40), ['update']);
  assert.deepEqual([s.out[0].token, s.out[0].pass.id, s.out[0].pass.startAt], [ACT, s.id, T0 + 240000]);
  assert.deepEqual(await s.seen(40, 80), [], 'not again so soon');
  assert.deepEqual(await s.seen(61, 80), ['update']);
  assert.deepEqual(await s.seen(95, 80, { bearing: 111 }), ['update']);
  assert.deepEqual(await s.seen(130, 80, { bearing: 200, elevation: 85 }), ['update'], 'was not near the zenith before');
  assert.deepEqual(await s.seen(165, 80, { bearing: 20, elevation: 86 }), [], 'overhead the bearing means little');
});

test('while the plane is in sight nothing is sent, and it ends with the window', async () => {
  const s = await running();
  s.token();
  for (const sec of [150, 199, 210, 240, 259, 270, 300, 319]) assert.deepEqual(await s.seen(sec), [], `${sec}`);
  assert.deepEqual(await s.at(320), ['end']);
  assert.equal(s.out[0].ended, 'over');
  assert.deepEqual(await s.at(325), []);
  assert.equal(s.alerts.watching(T0 + 325000), true, 'the alerts are still on');
});

test('it ends when the prediction no longer holds, but not for one odd fix', async () => {
  const s = await running();
  s.token();
  assert.deepEqual(await s.at(20, row({ turning: true }, null)), []);
  assert.deepEqual(await s.seen(30), []);
  assert.deepEqual(await s.at(40, row({ turning: true }, null)), []);
  assert.deepEqual(await s.at(50), []);
  assert.deepEqual(await s.at(60), ['end']);
  assert.equal(s.out[0].ended, 'lost');
  assert.deepEqual(await s.seen(70), [], 'not started again');
});

test('a running activity keeps home watched into the quiet hours, and a token that comes late still gets its end', async () => {
  const s = await running();
  s.devices.put('phone-0000', { alerts: { enabled: false } });
  assert.equal(s.alerts.watching(T0 + 10000), false);
  s.token();
  assert.equal(s.alerts.watching(T0 + 10000), true);
  assert.equal(s.alerts.watching(T0 + 321000), false);
  assert.deepEqual(await s.at(400), ['end']);
  s.answer({ ok: false, dead: true, reason: 'ExpiredToken' });
  assert.deepEqual(await s.at(405), []);
});

test('a device with several channels hears of a pass once, and by the next one when the first is dead', async () => {
  const devices = createDevices(openDb(null)), out = [];
  devices.put('phone-0000', { deviceToken: TOKEN, environment: 'sandbox', alerts: { enabled: true, quietHours: null, maxPerHour: 6 },
    webPush: { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: createECDH('prime256v1').generateKeys('base64url'), auth: 'BTBZMqHH6r4Tts7J_aSIgg' } } });
  let dead = false, rows = [row()];
  const say = (kind, r) => ({ alert: async (d, token, pass) => { out.push([kind, pass.hex]); return r(); }, close() {} });
  const overhead = { passes: () => rows, settled: () => true, horizon: () => 'ready' };
  const make = (web = true) => createAlerts({ devices, overhead, apns: say('apns', () => ({ ok: !dead, dead })), web: web ? say('web', () => ({ ok: true, dead: false })) : null });
  const alerts = make(), tick = async (now) => { out.length = 0; alerts.tick(now); await alerts.idle(); return out; };
  assert.deepEqual(await tick(T0), [['apns', 'abc123']]);
  assert.deepEqual(await tick(T0 + 5000), []);
  dead = true; rows = [row({ hex: 'b' })];
  assert.deepEqual(await tick(T0 + 10000), [['apns', 'b'], ['web', 'b']]);
  rows = [row({ hex: 'c' })];
  assert.deepEqual(await tick(T0 + 15000), [['web', 'c']]);
  assert.equal(devices.sent.count('phone-0000', 0), 3, 'counted once each');
  assert.equal(make(false).watching(T0), false, 'nothing left that reaches it');
});
