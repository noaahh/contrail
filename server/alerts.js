// Who gets an alert for which pass, and when. Straight-line predictions are poor far out, so it
// alerts late, never for a turning plane, and once per pass and device. How an alert travels is
// the senders' business (server/apns.js, server/web-push.js); without a sender there are no alerts.
import { randomUUID } from 'node:crypto';
import { wrap180 } from '../core/view.js';
import { isQuiet } from './devices.js';

export const TICK_MS = 5000;
const HOUR_MS = 3600000;
const NOTICE_S = 30; // with less than this to its best moment, nobody gets outside in time
const REPEAT_MS = 30 * 60000; // the same plane back sooner than this is still the same pass (circling, a go-around)
// What is worth waking the lock screen for; it counts down by itself.
const SHIFT_MS = 30000, SHIFT_DEG = 20, UPDATE_MS = 30000;
const ZENITH = 75; // deg: this high up the bearing hardly matters and flips easily
const LOST_MS = 20000; // the prediction has to be gone this long, not for one odd fix

// A pass row (core/tracker.js) with a window, as sent to a phone: absolute times in epoch ms, and
// where to look at the best moment.
export function passOf(row, now, id) {
  const w = row.window, at = (s) => now + s * 1000;
  return {
    id, hex: row.hex, name: row.name, callsign: row.callsign, type: row.type, registration: row.registration, aircraft: row.aircraft, airline: row.airline,
    dest: row.dest, origin: row.origin ?? null, destination: row.destination ?? null, originCity: row.originCity ?? null, destinationCity: row.destinationCity ?? null,
    startAt: at(w.start), bestAt: at(w.best), endAt: at(w.end), bearing: w.bearing, elevation: w.elevation,
    from: row.from, dist: row.dist, alt: row.alt, sunlit: row.sunlit,
  };
}

// The pass as predicted now. What has already happened stays as it was: once the best moment is
// over, every new prediction would call this very second the best.
function revise(pass, row, now) {
  const next = passOf(row, now, pass.id);
  if (row.window.start === 0) next.startAt = Math.min(pass.startAt, now);
  if (pass.bestAt <= now) Object.assign(next, { bestAt: pass.bestAt, bearing: pass.bearing, elevation: pass.elevation });
  return next;
}
function shifted(a, b) {
  return ['startAt', 'bestAt', 'endAt'].some((k) => Math.abs(a[k] - b[k]) >= SHIFT_MS)
    || (Math.min(a.elevation, b.elevation) < ZENITH && Math.abs(wrap180(a.bearing - b.bearing)) >= SHIFT_DEG);
}

// devices: server/devices.js. overhead: server/overhead.js. Senders, null when not available, each
// call taking (device, token, pass, ...) and resolving to { ok, dead, reason }:
// apns: { alert, startActivity, updateActivity, endActivity, close }, web: { alert, close }.
export function createAlerts({ devices, overhead, apns = null, web = null }) {
  const { sent } = devices;
  const pending = new Set(); // sends on their way
  const busy = new Set(); // Live Activities with one on its way
  const lostAt = new Map(); // alert id -> when its prediction went away

  // The ways an alert can reach a device, best first: the app's own before the browser's.
  const channels = (d) => [['device', apns, d.token], ['web', web, d.web]].filter(([, sender, token]) => sender && token);
  const reachable = (d) => channels(d).length > 0 || !!(apns && d.startToken);
  const listening = (now) => devices.list().filter((d) => d.alerts.enabled && reachable(d) && !isQuiet(d.alerts.quietHours, now));
  const activities = () => (apns ? sent.activities() : []);

  // Runs a send in the background and forgets a token that turned out dead.
  function send(kind, device, token, promise, done) {
    const p = promise.then((r) => {
      if (r.dead) { devices.forget(device.id, kind, token); console.log(`alerts: a ${kind} ${kind === 'web' ? 'subscription' : 'token'} is no longer valid, removed`); }
      done?.(r);
    }).catch((e) => console.error('alerts:', e)).finally(() => pending.delete(p));
    pending.add(p);
  }
  // One alert however many ways there are: the next is tried only when the one before turned out dead.
  function notify(device, pass, now, [first, ...rest] = channels(device)) {
    if (!first) return;
    const [kind, sender, token] = first;
    send(kind, device, token, sender.alert(device, token, pass, now), (r) => { if (r.dead) notify(device, pass, now, rest); });
  }

  function due(device, row, now) {
    const { minElev, leadS, types, maxPerHour } = device.alerts, w = row.window;
    return w && !row.turning && overhead.settled(row.hex) && w.start <= leadS && w.best >= NOTICE_S && w.elevation >= minElev
      && (!types || types.includes(row.type)) && !sent.has(device.id, row.hex, now - REPEAT_MS)
      && sent.count(device.id, now - HOUR_MS) < maxPerHour;
  }
  function alert(device, row, now) {
    const pass = passOf(row, now, randomUUID());
    sent.add(device.id, pass, now); // before sending: a restart in between must not send it twice
    notify(device, pass, now);
    if (apns && device.startToken) send('start', device, device.startToken, apns.startActivity(device, device.startToken, pass, now));
    console.log(`alert: ${row.callsign} in ${Math.round(row.window.start / 60)} min`);
  }

  // One running Live Activity: moved when the prediction shifts, ended when there is nothing left to see.
  function follow(a, row, now) {
    const device = devices.get(a.deviceId);
    if (!device || busy.has(a.id)) return;
    const holds = row?.window && !row.turning;
    if (holds) lostAt.delete(a.id);
    else if (!lostAt.has(a.id)) lostAt.set(a.id, now);
    const over = now >= a.pass.endAt, lost = !holds && now - lostAt.get(a.id) >= LOST_MS;
    if (over || lost) {
      busy.add(a.id);
      const ended = over || now >= a.pass.bestAt ? 'over' : 'lost';
      send('activity', device, a.activityToken, apns.endActivity(device, a.activityToken, a.pass, ended, now), (r) => {
        busy.delete(a.id); lostAt.delete(a.id);
        if (r.reason !== 'closed') sent.ended(a.id, now);
      });
    } else if (holds && now - (a.updatedAt ?? 0) >= UPDATE_MS) {
      const next = revise(a.pass, row, now);
      if (!shifted(a.pass, next)) return;
      busy.add(a.id);
      sent.tried(a.id, now);
      send('activity', device, a.activityToken, apns.updateActivity(device, a.activityToken, next, now), (r) => {
        busy.delete(a.id);
        if (r.ok) sent.updated(a.id, next);
      });
    }
  }

  return {
    // Is somebody relying on home being watched, with no app open?
    watching(now = Date.now()) {
      return listening(now).length > 0 || activities().some((a) => a.pass.endAt > now);
    },
    tick(now = Date.now()) {
      const wanted = listening(now), running = activities();
      if (!wanted.length && !running.length) return;
      const rows = overhead.passes(now);
      if (overhead.horizon() === 'loading') return; // a moment: the hills decide what can be seen
      for (const a of running) follow(a, rows.find((r) => r.hex === a.hex), now);
      for (const d of wanted) for (const row of rows) if (due(d, row, now)) alert(d, row, now);
    },
    idle: async () => { while (pending.size) await Promise.all(pending); },
    async stop() {
      apns?.close();
      web?.close();
      await this.idle();
    },
  };
}
