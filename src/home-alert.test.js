import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createHomeAlert, samePass } from './home-alert.js';

const NOW = 1_800_000_000_000, MIN = 60000, HOME = { lat: 47.3779, lon: 8.5403 }, AWAY = { lat: 46.20439, lon: 6.14316 };
const PASS = { id: 'p1', hex: '4b1805', callsign: 'SWR8', name: 'Swiss A220', startAt: NOW + 4 * MIN, bestAt: NOW + 5 * MIN, endAt: NOW + 6 * MIN };
const row = (more = {}) => ({ hex: '4b1805', callsign: 'SWR8', window: { start: 240, best: 300, end: 360 }, ...more });

// The app around it. fix: what the device would say; allowed: whether it may without a question.
function setup({ fix = null, allowed = false, reply = PASS, kept = null, place = null } = {}) {
  let s = { ready: true, station: HOME, passes: [], alert: null, standIn: null, panel: 'menu', settings: { place } };
  const subs = new Set(), w = { now: NOW, picked: [], asked: 0, reply, fix };
  const store = { get: () => s, set: (n) => { s = { ...s, ...n }; subs.forEach((f) => f()); }, subscribe: (f) => { subs.add(f); return () => subs.delete(f); } };
  // As PlaneGazing.jsx: another place, another scene, without planes at first.
  let shown = null;
  subs.add(() => { if (s.standIn !== shown) { shown = s.standIn; store.set({ ready: false, passes: [] }); } });
  let last = null;
  w.store = store;
  w.sky = (...passes) => store.set({ ready: true, passes });
  w.flow = createHomeAlert({
    store, now: () => w.now, lookMs: 30, locateMs: 30,
    actions: { select: (hex) => { w.picked.push(hex); }, setMode() {} },
    readAlert: async () => { if (w.reply instanceof Error) throw w.reply; return w.reply; },
    kept: async () => ({ pass: kept, minElev: 20 }), lastFix: () => last, mayLocate: async () => allowed,
    locate: async () => { w.asked++; if (!w.fix) throw new Error('not allowed'); last = { accuracy: 10, at: w.now, ...w.fix }; return last; },
  });
  w.state = () => s.alert?.state;
  w.rest = () => new Promise((r) => setTimeout(r, 0));
  return w;
}

test('the same pass, not just the same aircraft', () => {
  assert.ok(samePass(PASS, row(), NOW));
  assert.ok(samePass(PASS, row({ callsign: null }), NOW));
  assert.ok(!samePass(PASS, row({ callsign: 'SWR9' }), NOW), 'its next flight');
  assert.ok(!samePass(PASS, row({ hex: 'abcdef' }), NOW));
  assert.ok(!samePass(PASS, row({ window: { best: 3600 } }), NOW), 'an hour later');
  assert.ok(!samePass(PASS, row({ window: undefined }), NOW + 60 * MIN));
  assert.ok(!samePass(PASS, null, NOW) && !samePass(null, row(), NOW));
});

test('verified at home: straight to Outside, on the sky at home, the setting untouched', async () => {
  const place = { kind: 'picked', ...AWAY }, w = setup({ fix: HOME, allowed: true, place });
  await w.flow.open('p1');
  assert.deepEqual([w.state(), w.store.get().panel, w.store.get().standIn, w.store.get().settings.place], ['home', 'outside', { place: null, minElev: 20 }, place]);
  await w.rest();
  w.sky(row({ callsign: 'SWR9' }));
  assert.deepEqual(w.picked, [], 'no other flight takes its place');
  w.sky(row());
  w.sky(row());
  assert.deepEqual(w.picked, ['4b1805'], 'selected once');
  w.flow.done();
  assert.deepEqual([w.store.get().alert, w.store.get().standIn, w.store.get().panel], [null, null, null]);
});

test('away or unknown: asks, without bringing up a question by itself', async () => {
  const unknown = setup({ fix: HOME });
  await unknown.flow.open('p1');
  assert.deepEqual([unknown.state(), unknown.asked, unknown.store.get().standIn, unknown.store.get().panel], ['ask', 0, null, null]);
  for (const fix of [AWAY, { ...HOME, accuracy: 800 }, { ...HOME, at: NOW - 20000 }]) {
    const w = setup({ fix, allowed: true });
    await w.flow.open('p1');
    assert.equal(w.state(), 'ask', JSON.stringify(fix));
  }
  unknown.flow.showHome();
  assert.deepEqual([unknown.state(), unknown.store.get().alert.label, unknown.store.get().standIn], ['preview', 'View from home', { place: null, minElev: 20 }]);
  await unknown.flow.checkHere();
  assert.equal(unknown.state(), 'home', 'found to be there after all');
});

test('checked from away: found in the sky there, or not', async () => {
  const w = setup({ fix: AWAY });
  await w.flow.open('p1');
  w.store.set({ passes: [row()] }); // still those over home
  await w.flow.checkHere();
  assert.deepEqual([w.state(), w.store.get().standIn.place.kind, w.store.get().standIn.place.lat], ['looking', 'device', AWAY.lat]);
  await w.rest();
  assert.equal(w.state(), 'looking', 'what is over home says nothing about here');
  w.sky(row({ window: undefined }));
  assert.equal(w.state(), 'looking', 'behind the hills');
  w.sky(row());
  assert.equal(w.state(), 'here');
  w.flow.find();
  assert.equal(w.store.get().panel, 'outside');
  await Bun.sleep(50);
  assert.equal(w.state(), 'here');

  const none = setup({ fix: AWAY });
  await none.flow.open('p1');
  await none.flow.checkHere();
  none.sky(row({ callsign: 'SWR9' }));
  await Bun.sleep(50);
  assert.equal(none.state(), 'absent');
});

test('no position: I’m at home, or a point on the map, which is only to look from', async () => {
  const w = setup();
  await w.flow.open('p1');
  await w.flow.checkHere();
  assert.equal(w.state(), 'nowhere');
  w.flow.pickOnMap();
  assert.deepEqual([w.state(), w.store.get().picking], ['picking', true]);
  w.flow.picked(AWAY);
  await w.rest();
  w.sky(row());
  assert.deepEqual([w.state(), w.store.get().alert.label, w.store.get().settings.place], ['preview', 'View from picked point', null]);
  w.flow.home();
  assert.equal(w.state(), 'home');
});

test('gone: over, unknown to the server, or over while looking', async () => {
  const gone = Object.assign(new Error('404'), { status: 404 });
  const unknown = setup({ reply: gone });
  await unknown.flow.open('p1');
  assert.deepEqual([unknown.state(), unknown.store.get().alert.pass], ['ended', null]);
  const kept = setup({ reply: gone, kept: PASS });
  await kept.flow.open('p1');
  assert.deepEqual([kept.state(), kept.store.get().alert.pass], ['ended', PASS]);
  const late = setup({ reply: { ...PASS, endAt: NOW } });
  await late.flow.open('p1');
  assert.equal(late.state(), 'ended');

  const w = setup({ fix: HOME, allowed: true });
  await w.flow.open('p1');
  await w.rest();
  w.sky(row());
  w.now = PASS.endAt + 1;
  w.sky(row({ window: { best: -61, end: 5 } }));
  assert.equal(w.state(), 'home', 'a little longer in sight than expected');
  w.sky();
  assert.deepEqual([w.state(), w.store.get().panel, w.store.get().standIn], ['ended', null, null]);
});

test('offline: said so, tried again; over by what the push said is over', async () => {
  const w = setup({ reply: new TypeError('Failed to fetch'), kept: PASS });
  await w.flow.open('p1');
  assert.deepEqual([w.state(), w.store.get().alert.pass.name], ['offline', 'Swiss A220']);
  w.reply = PASS;
  await w.flow.retry();
  assert.equal(w.state(), 'ask');
  const dead = setup({ reply: new TypeError('Failed to fetch') });
  dead.store.set({ station: null, error: null });
  await dead.flow.open('p1');
  assert.equal(dead.state(), 'offline');
  const over = setup({ reply: new TypeError('Failed to fetch'), kept: { ...PASS, endAt: NOW - 1 } });
  await over.flow.open('p1');
  assert.equal(over.state(), 'ended');
});

test('a newer alert takes over, choosing another place ends it, and nonsense is ignored', async () => {
  const w = setup();
  for (const id of ['', '<x>', null, undefined, 5, 'a b']) await w.flow.open(id);
  assert.equal(w.store.get().alert, null);
  const first = w.flow.open('p0');
  await w.flow.open('p1');
  await first;
  assert.deepEqual([w.store.get().alert.id, w.state()], ['p1', 'ask']);
  w.flow.showHome();
  await w.rest();
  w.store.set({ settings: { place: { kind: 'picked', ...AWAY } }, panel: 'menu' });
  assert.deepEqual([w.store.get().alert, w.store.get().standIn, w.store.get().panel], [null, null, 'menu']);
});
