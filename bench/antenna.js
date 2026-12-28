// A made-up antenna: which messages of the planes up there it hears, and how loud. Its answers are
// readsb's aircraft.json and stats.json, so the server cannot tell it from the real thing except by the
// `simulated` in them. All numbers are assumptions, chosen to look like a small antenna on a roof. It
// says nothing about how yours will do.
import { createFrame, FT } from '../core/geo.js';
import { NO_GEOID } from '../core/geoid.js';
import { flatHorizon, hiddenBy } from '../core/horizon.js';
import { sightOf } from '../core/reception.js';
import { reckon, toFix } from '../core/tracker.js';
import { bytesToHex, encodeSlot } from './frames.js';
import { rng } from './traffic.js';

const LEVEL_10KM = -9;    // dBFS of a plane 10 km away; 6 dB less for twice the distance
const LOUDEST = -1.5, FAINTEST = -31; // of a message at FAINTEST half are lost
const FADE = 3;           // dB up or down from one message to the next
const TREES = 10;         // dB lost through a `blocked` sector; hills let nothing through
const COLLIDE = 0.12;     // share lost to other messages at the same time
const SENDS = 6, POSITIONS = 2, MUTE_SENDS = 3; // messages a second; a plane without ADS-B only answers radars
const NOISE = -34;        // dBFS
const BASE_MS = 110, MESSAGE_MS = 0.12; // the decoder's work, for each second and each message
const FORGET_MS = 60000;

// The same planes are always the ones without ADS-B, or the ones only you hear.
const oneIn = (n, hex, salt) => (Math.imul(parseInt(hex.replace('~', ''), 16) + salt, 2654435761) >>> 8) % n === 0;
export const isMute = (hex) => oneIn(7, hex, 1);
const onlyYours = (hex) => oneIn(9, hex, 2);
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// Where a plane is at `now`: straight on from its report. null on the ground or without a height.
function fixAt(a, now, geoid) {
  const fix = toFix(a, geoid), f = fix && reckon(fix, now);
  return f && Number.isFinite(f.alt) ? f : null;
}
const KEEP = ['flight', 'r', 't', 'desc', 'squawk', 'alt_baro', 'alt_geom', 'gs', 'track', 'baro_rate', 'geom_rate'];
const pick = (a, keys) => Object.fromEntries(keys.filter((k) => a[k] != null).map((k) => [k, a[k]]));

// location, blocked: as in config.json. tick() once a second with what is up there and returns
// the frames heard in that second: [{ t, level, bytes, hex }] sorted by time.
export function createAntenna({ location, blocked = [], geoid = NO_GEOID, seed = 1, onFrames }) {
  const random = rng(seed), frameRandom = rng((seed ^ 0x9e3779b9) >>> 0), heard = new Map(), minute = []; // minute: [at, messages] a tick
  let horizon, frame, total = 0;
  // ground: ellipsoidal metres, as server/horizon.js works it out.
  function stand(h, ground) { horizon = h; frame = createFrame(location.lat, location.lon, ground + location.eyeHeightM); }
  stand(flatHorizon(location.eyeHeightM), location.alt + geoid.undulation(location.lat, location.lon));

  // The level at which a plane's messages arrive on average, or null when a hill is in the way.
  function levelOf(f) {
    const { az, el, dist, slant } = sightOf(frame, f);
    const hidden = hiddenBy(horizon, blocked, az, el, dist);
    if (hidden === 'hill' || hiddenBy(horizon, [], az, el, dist)) return null;
    return LEVEL_10KM - 20 * Math.log10(Math.max(slant, 100) / 10000) - (hidden ? TREES : 0);
  }

  function tick(planes, now) {
    let n = 0;
    const frames = [];
    for (const a of planes) {
      const fix = toFix(a, geoid), f = fix && reckon(fix, now);
      const level = f && Number.isFinite(f.alt) ? levelOf(f) : null;
      if (level == null) continue;
      const mute = isMute(a.hex);
      let p = heard.get(a.hex);
      for (let i = 0; i < (mute ? MUTE_SENDS : SENDS); i++) {
        const l = Math.min(LOUDEST, level + (random() + random() - 1) * 2 * FADE);
        if (random() > (1 - COLLIDE) / (1 + Math.exp(FAINTEST - l))) continue;
        if (!p) heard.set(a.hex, p = { messages: 0, levels: [], posAt: null });
        p.a = a; p.mute = mute; p.messages++; p.at = now; n++;
        p.levels.push(l); if (p.levels.length > 8) p.levels.shift(); // readsb averages the last few as well
        if (!mute && i < POSITIONS) { p.posAt = now; p.lat = f.lat; p.lon = f.lon; }
        // Spread frames within the second; even and odd positions sit in opposite halves (~0.5 s apart).
        const offset = !mute && i === 0 ? Math.floor(frameRandom() * 450)
          : !mute && i === 1 ? 500 + Math.floor(frameRandom() * 450)
            : Math.floor(frameRandom() * 1000);
        const t = now + offset;
        const pos = !mute && i < POSITIONS ? (reckon(fix, t) ?? f) : f;
        const alt_baro = Number.isFinite(a.alt_baro) ? a.alt_baro : Math.round(pos.alt / FT / 25) * 25;
        const bytes = encodeSlot({ ...a, lat: pos.lat, lon: pos.lon, alt_baro }, i, mute);
        frames.push({ t, level: l, bytes, hex: bytesToHex(bytes) });
      }
    }
    frames.sort((a, b) => a.t - b.t);
    total += n;
    minute.push([now, n]);
    while (minute[0][0] <= now - 60000) minute.shift();
    for (const [hex, p] of heard) if (now - p.at > FORGET_MS) heard.delete(hex);
    onFrames?.(frames);
    return frames;
  }

  const power = (levels) => 10 * Math.log10(levels.reduce((s, l) => s + 10 ** (l / 10), 0) / levels.length);
  return {
    stand, tick,
    aircraft: (now) => ({
      now: now / 1000, messages: total, simulated: true,
      aircraft: [...heard].map(([hex, p]) => ({
        hex, type: p.mute ? 'mode_s' : 'adsb_icao', ...pick(p.a, p.mute ? ['alt_baro', 'squawk'] : KEEP),
        ...(p.posAt != null && { lat: round(p.lat, 6), lon: round(p.lon, 6), seen_pos: round((now - p.posAt) / 1000, 1) }),
        messages: p.messages, seen: round((now - p.at) / 1000, 1), rssi: round(power(p.levels), 1),
      })),
    }),
    stats: (now) => ({
      now: now / 1000, simulated: true,
      last1min: { start: (minute.length ? minute[0][0] - 1000 : now) / 1000, end: now / 1000, messages: minute.reduce((s, [, n]) => s + n, 0),
        local: { noise: NOISE }, cpu: { demod: minute.reduce((s, [, n]) => s + BASE_MS + n * MESSAGE_MS, 0) } },
    }),
  };
}

// The other side for comparing: what a public API has of the same planes. Many antennas, so hills do not
// matter, but it is some seconds late, and a few planes only you hear.
const LATE_MS = 5000;
export function publicView(planes, now, { lat, lon, radiusM }, geoid = NO_GEOID) {
  const here = createFrame(lat, lon, 0), ac = [];
  for (const a of planes) {
    const f = !onlyYours(a.hex) && fixAt(a, now - LATE_MS, geoid);
    if (!f) continue;
    const v = here.toEnu(f.lat, f.lon, 0);
    if (Math.hypot(v[0], v[1]) > radiusM) continue;
    ac.push({ hex: a.hex, type: isMute(a.hex) ? 'mlat' : 'adsb_icao', ...pick(a, KEEP), lat: round(f.lat, 6), lon: round(f.lon, 6), seen_pos: LATE_MS / 1000, seen: LATE_MS / 1000 });
  }
  return { now, simulated: true, ac };
}
