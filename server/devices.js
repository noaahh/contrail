// The phones that want alerts: their push tokens or web push subscription, their preferences, and what was sent to them.
// Everything a phone sends is checked here. Tokens and subscriptions go in and never come out through the API, a
// log line or an error message.
import { MIN_ELEVS } from '../core/choices.js';
import { DAY_MS } from '../core/time.js';
import { parseSubscription } from './web-push.js';


// What a new device starts with, what is allowed, and what a settings screen offers: GET /api/config
// sends all of it, so no client has numbers of its own.
export const alertDefaults = (timeZone) => ({
  enabled: false,
  minElev: 20,      // deg: a pass counts, and opens, above this
  leadS: 240,       // this long before the plane comes into sight; straight tracks are guesswork much earlier
  quietHours: { from: '22:00', to: '07:00', timeZone }, // or null
  types: null,      // ICAO type designators, e.g. ['A388']; null: all
  maxPerHour: 2,
});
export const ALERT_RANGES = { minElev: [0, 90], leadS: [60, 900], maxPerHour: [1, 60] };
export const ALERT_CHOICES = { minElev: MIN_ELEVS, leadS: [60, 120, 180, 240, 300, 600], maxPerHour: [1, 2, 3, 4, 6] };
const KEYS = ['deviceToken', 'pushToStartToken', 'environment', 'webPush', 'alerts'];

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
// Apple does not promise a length; today they run from 64 to about 200 hex digits.
const TOKEN = /^(?:[0-9a-f]{2}){32,256}$/i, ID = /^[\w-]{8,64}$/, HHMM = /^([01]\d|2[0-3]):[0-5]\d$/, TYPE = /^[A-Z0-9]{2,4}$/;

function token(v, key) {
  if (typeof v !== 'string' || !TOKEN.test(v)) throw bad(`${key} must be a hex string`);
  return v.toLowerCase();
}
function only(v, keys, what) {
  if (!isObj(v)) throw bad(`${what} must be an object`);
  for (const k of Object.keys(v)) if (!keys.includes(k)) throw bad(`${what} has an unknown field`);
}

// timeZone: home's, unless the device names another.
function parseQuiet(q, timeZone) {
  if (q === null) return null;
  only(q, ['from', 'to', 'timeZone'], 'quietHours');
  q = { timeZone, ...q };
  if (!HHMM.test(q.from) || !HHMM.test(q.to) || q.from === q.to) throw bad('quietHours needs two different times, from and to, as "HH:MM"');
  // A fixed offset ("+02:00") would be an hour off half the year.
  try { if (typeof q.timeZone !== 'string' || !/^[A-Za-z]/.test(q.timeZone)) throw 0; clockIn(q.timeZone); } catch { throw bad('quietHours.timeZone must be an IANA time zone'); }
  return { from: q.from, to: q.to, timeZone: q.timeZone };
}
function parseAlerts(v, had, timeZone) {
  only(v, Object.keys(alertDefaults()), 'alerts');
  const a = { ...had, ...v };
  if (typeof a.enabled !== 'boolean') throw bad('alerts.enabled must be true or false');
  for (const [k, [lo, hi]] of Object.entries(ALERT_RANGES)) {
    const whole = k === 'minElev' || Number.isInteger(a[k]);
    if (typeof a[k] !== 'number' || !whole || !(a[k] >= lo && a[k] <= hi)) throw bad(`alerts.${k} must be a ${k === 'minElev' ? '' : 'whole '}number from ${lo} to ${hi}`);
  }
  a.quietHours = parseQuiet(a.quietHours, timeZone);
  if (a.types !== null) {
    if (!Array.isArray(a.types) || !a.types.length || a.types.length > 200 || !a.types.every((t) => typeof t === 'string' && TYPE.test(t.toUpperCase()))) {
      throw bad('alerts.types must be null or a list of ICAO type designators');
    }
    a.types = [...new Set(a.types.map((t) => t.toUpperCase()))];
  }
  return a;
}

const clocks = new Map();
function clockIn(timeZone) {
  if (!clocks.has(timeZone)) clocks.set(timeZone, new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  return clocks.get(timeZone);
}
// By the clock on the wall there, so a daylight saving change moves nothing. from counts, to does not.
export function isQuiet(quiet, now) {
  if (!quiet) return false;
  const t = clockIn(quiet.timeZone).format(now), { from, to } = quiet;
  return from < to ? t >= from && t < to : t >= from || t < to;
}

// db: server/db.js. timeZone: home's. allowEndpoint(url): for tests, instead of the known push services.
export function createDevices(db, { timeZone = 'UTC', allowEndpoint } = {}) {
  const read = (r) => r && {
    id: r.id, environment: r.environment || null, token: r.token, startToken: r.start_token, web: r.web && JSON.parse(r.web),
    alerts: JSON.parse(r.alerts), // always complete, so new defaults change no one's choices
  };
  const get = (id) => read(db.get('SELECT * FROM devices WHERE id = ?', id));
  const readSent = (r) => ({ id: r.id, deviceId: r.device_id, hex: r.hex, activityToken: r.activity_token, updatedAt: r.updated_at, pass: JSON.parse(r.pass) });

  return {
    get,
    list: () => db.all('SELECT * FROM devices').map(read),
    // Registers a device or changes what is given; the rest stays. Throws { status: 400 }.
    put(id, body, now = Date.now()) {
      if (!ID.test(id)) throw bad('the device id must be 8 to 64 letters, digits, - or _');
      only(body, KEYS, 'the device');
      return db.tx(() => {
        const had = get(id);
        const d = had ?? { environment: null, token: null, startToken: null, web: null, alerts: alertDefaults(timeZone) };
        if (!had && body.deviceToken == null && body.webPush == null) throw bad('deviceToken or webPush is missing');
        if (body.deviceToken !== undefined) d.token = token(body.deviceToken, 'deviceToken');
        if (body.pushToStartToken !== undefined) d.startToken = body.pushToStartToken === null ? null : token(body.pushToStartToken, 'pushToStartToken');
        if (body.webPush !== undefined) d.web = body.webPush === null ? null : parseSubscription(body.webPush, allowEndpoint);
        if (body.environment !== undefined) d.environment = body.environment;
        // Apple has two services; a browser's subscription names its own.
        if ((d.token || d.startToken || body.environment !== undefined) && !['sandbox', 'production'].includes(d.environment)) throw bad('environment must be "sandbox" or "production"');
        if (body.alerts !== undefined) d.alerts = parseAlerts(body.alerts, d.alerts, timeZone);
        const web = d.web && JSON.stringify(d.web);
        // A reinstalled app may come back under a new id: one phone, one device.
        if (d.token) for (const r of db.all('SELECT id FROM devices WHERE token = ? AND id != ?', d.token, id)) this.remove(r.id);
        if (web) for (const r of db.all('SELECT id FROM devices WHERE web = ? AND id != ?', web, id)) this.remove(r.id);
        db.run(`INSERT INTO devices (id, environment, token, start_token, web, alerts, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET environment = excluded.environment, token = excluded.token, start_token = excluded.start_token,
          web = excluded.web, alerts = excluded.alerts, updated_at = excluded.updated_at`,
        id, d.environment ?? '', d.token, d.startToken, web, JSON.stringify(d.alerts), now, now);
        return get(id);
      });
    },
    // Its alerts stay for their day: a tap on one still opens it, and turning alerts off and on
    // again does not repeat them. Its Live Activities are let go.
    remove(id) {
      db.run('UPDATE alerts SET activity_token = NULL WHERE device_id = ?', id);
      db.run('DELETE FROM devices WHERE id = ?', id);
    },
    // The push service says this token (kind web: subscription) is dead. Only that one: the phone may
    // have sent a new one meanwhile.
    forget(id, key, dead) {
      if (key === 'activity') db.run('UPDATE alerts SET activity_token = NULL WHERE device_id = ? AND activity_token = ?', id, dead);
      else {
        const column = { device: 'token', start: 'start_token', web: 'web' }[key];
        db.run(`UPDATE devices SET ${column} = NULL WHERE id = ? AND ${column} = ?`, id, key === 'web' ? JSON.stringify(dead) : dead);
      }
    },
    // What the API answers: whether there are tokens, not which.
    view: (d) => ({ id: d.id, environment: d.environment, hasDeviceToken: !!d.token, hasPushToStartToken: !!d.startToken, hasWebPush: !!d.web, alerts: d.alerts }),

    // --- alerts sent, one row per pass and device; the row's id names its Live Activity too ---
    sent: {
      // The pass of one alert, by its id alone; null when unknown or older than a day.
      get(id, now = Date.now()) {
        const r = db.get('SELECT pass FROM alerts WHERE id = ? AND at > ?', id, now - DAY_MS);
        return r && JSON.parse(r.pass);
      },
      add: (deviceId, pass, now) => db.run('INSERT INTO alerts (id, device_id, hex, at, best_at, pass) VALUES (?, ?, ?, ?, ?, ?)',
        pass.id, deviceId, pass.hex, now, pass.bestAt, JSON.stringify(pass)),
      count: (deviceId, since) => db.get('SELECT count(*) AS n FROM alerts WHERE device_id = ? AND at > ?', deviceId, since).n,
      has: (deviceId, hex, bestSince) => !!db.get('SELECT 1 AS x FROM alerts WHERE device_id = ? AND hex = ? AND best_at > ? LIMIT 1', deviceId, hex, bestSince),
      // The phone's token for the Live Activity started for that alert. false: no such alert.
      setActivityToken: (deviceId, id, body) => {
        only(body, ['token'], 'the activity');
        return db.run('UPDATE alerts SET activity_token = ? WHERE id = ? AND device_id = ?', token(body.token, 'token'), id, deviceId).changes > 0;
      },
      activities: () => db.all('SELECT * FROM alerts WHERE activity_token IS NOT NULL AND ended_at IS NULL').map(readSent),
      tried: (id, now) => db.run('UPDATE alerts SET updated_at = ? WHERE id = ?', now, id),
      updated: (id, pass) => db.run('UPDATE alerts SET pass = ?, best_at = ? WHERE id = ?', JSON.stringify(pass), pass.bestAt, id),
      ended: (id, now) => db.run('UPDATE alerts SET ended_at = ? WHERE id = ?', now, id),
      prune: (now = Date.now()) => db.run('DELETE FROM alerts WHERE at < ?', now - DAY_MS),
    },
  };
}
