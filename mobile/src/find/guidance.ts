import { wrap180 } from '@core/view.js';

// Find's judgement, one step per frame on the UI thread and nothing else: whether the compass can
// be believed, which way to turn, when a tap is due and when you are there. Times are the clock of
// the sensor readings in ms, angles degrees. Both machines change the state they are given.

// --- the compass ------------------------------------------------------------------------------
// The design asks for 15 degrees; expo-location only says "within 20" (its best level), so that it is.
export const ACCURACY_MAX = 20, POSE_MAX_MS = 500, JUMP_DEG = 25, JUMP_MS = 250, SETTLE_MS = 2000, START_MS = 1500;
export type Trust = {
  since: number | null;   // when it began to look right; null while it does not
  ok: boolean;
  began: number | null; doubted: boolean; // doubted once: from then on it has to settle first
  trail: { t: number; heading: number; turned: number }[]; // the last quarter second
  turned: number;         // degrees turned in all, by the gyro
};
export const newTrust = (): Trust => { 'worklet'; return { since: null, ok: false, began: null, doubted: false, trail: [], turned: 0 }; };
export type Reading = {
  now: number;
  poseAt: number;          // when the last pose came, NaN before the first
  north: boolean;          // the pose is measured from true north
  accuracy: number | null; // of the heading; null: iOS calls it unreliable
  heading: number; level: number; // where the back of the phone points, and how high
  rate: number;            // degrees per second by the gyro
  dt: number;              // ms since the last step
};
// Is the heading good enough to guide by? A steady magnetic bias cannot be told from here.
// most: how far off the heading may be, in degrees.
export function trust(s: Trust, r: Reading, most = ACCURACY_MAX): boolean {
  'worklet';
  s.turned += (r.rate * r.dt) / 1000;
  s.began ??= r.now;
  while (s.trail.length && r.now - s.trail[0].t > JUMP_MS) s.trail.shift();
  let good = r.north && r.accuracy != null && r.accuracy >= 0 && r.accuracy <= most && r.now - r.poseAt <= POSE_MAX_MS;
  // The heading ran away while the phone did not turn. Near the zenith a heading means little.
  if (good && Math.abs(r.level) < 70) {
    const was = s.trail[0];
    if (was) {
      const jumped = Math.abs(wrap180(r.heading - was.heading)) * Math.cos((r.level * Math.PI) / 180);
      if (jumped - Math.abs(s.turned - was.turned) > JUMP_DEG) good = false;
    }
    s.trail.push({ t: r.now, heading: r.heading, turned: s.turned });
  } else s.trail = [];
  if (!good) { if (s.ok || r.now - s.began > START_MS) s.doubted = true; s.since = null; s.ok = false; s.trail = []; return false; }
  s.since ??= r.now;
  if (!s.doubted || r.now - s.since >= SETTLE_MS) s.ok = true;
  return s.ok;
}

// --- the way there -----------------------------------------------------------------------------
// Taps: the closer, the faster. [error over this, spacing]; the last band is the target itself.
export const BANDS: [number, number][] = [[90, 1600], [45, 1100], [25, 700], [15, 440], [10, 260]];
const INSIDE = BANDS.length, HYSTERESIS = 2, NEAR = 3; // from band NEAR + 1 on you are within 15 degrees
const HOLD_MS = 350, SECOND_MS = 140, OUT_DEG = 15, OUT_MS = 400, AGAIN_MS = 2000, SMOOTH_MS = 100;
export const LATE_MS = 50; // a tap this late would mislead: it is dropped
export const RAISE = -10, LOWER = -20; // lower than this the picture would be mostly ground
const RAISE_MS = 300, AXIS_DEG = 4, OVERHEAD = 70, BEHIND = 175;

export type Cue = 'raise' | 'right' | 'left' | 'up' | 'down' | 'watch' | 'locked' | 'none';
export type Tap = 'light' | 'medium';
export type Guide = {
  raised: boolean; raisedSince: number | null;
  error: number | null; at: number; band: number;
  last: number;             // when the last tap was due
  second: number | null;    // the confirmation's second tap
  inside: number | null; outside: number | null; locked: boolean; confirmed: number;
  axis: 'x' | 'y'; side: 'right' | 'left'; cue: Cue;
};
export const newGuide = (): Guide => {
  'worklet';
  return { raised: false, raisedSince: null, error: null, at: 0, band: 0, last: -Infinity, second: null, inside: null, outside: null, locked: false, confirmed: -Infinity, axis: 'x', side: 'right', cue: 'none' };
};
export type Look = {
  now: number;
  ok: boolean;              // the compass can be believed and following is on
  pitch: number;            // how high the back of the phone points
  aim: 'live' | 'opening' | null;
  canLock: boolean;         // the target is really in view there (cue.ts)
  rough: boolean;           // more than five minutes out, or an estimate: no taps
  error: number;            // between the phone's back and the target
  right: number; up: number; // the two parts of it, on level axes (camera.ts offAxis)
  height: number;           // of the target
};
export type Said = { cue: Cue; tap: Tap | null; error: number };

const bandOf = (error: number, was: number) => {
  'worklet';
  let b = was;
  while (b < INSIDE && error <= BANDS[b][0] - (b >= was ? 0 : HYSTERESIS)) b++;
  while (b > 0 && error > BANDS[b - 1][0] + HYSTERESIS) b--;
  return b;
};
const quiet = (g: Guide) => { 'worklet'; g.error = null; g.second = null; g.inside = null; g.outside = null; g.locked = false; g.band = 0; g.last = -Infinity; };

export function guide(g: Guide, l: Look): Said {
  'worklet';
  // A phone lying flat points at the ground: nothing to say until its back is up.
  if (l.pitch < LOWER) { g.raised = false; g.raisedSince = null; }
  else if (!g.raised) {
    if (l.pitch > RAISE) { g.raisedSince ??= l.now; if (l.now - g.raisedSince >= RAISE_MS) g.raised = true; } else g.raisedSince = null;
  }
  if (!l.ok || !l.aim || !g.raised) {
    quiet(g);
    g.cue = l.ok && !g.raised ? 'raise' : 'none';
    return { cue: g.cue, tap: null, error: l.error };
  }

  const fresh = g.error == null, before = fresh ? l.now : g.at;
  g.error = fresh ? l.error : g.error! + (l.error - g.error!) * (1 - Math.exp(-(l.now - g.at) / SMOOTH_MS));
  g.at = l.now;
  const error = g.error!;
  g.band = fresh ? bandOf(error, 0) : bandOf(error, g.band);
  const live = l.aim === 'live' && l.canLock;
  let tap: Tap | null = null;

  // There: held for a moment, then two taps, then quiet until you look away.
  if (live) {
    if (g.band === INSIDE) g.inside ??= l.now; else g.inside = null;
    if (!g.locked && g.inside != null && l.now - g.inside >= HOLD_MS) {
      g.locked = true;
      if (l.now - g.confirmed >= AGAIN_MS) { g.confirmed = l.now; tap = 'medium'; g.second = l.now + SECOND_MS; }
    }
    if (g.locked) {
      if (error > OUT_DEG) g.outside ??= l.now; else g.outside = null;
      if (g.outside != null && l.now - g.outside >= OUT_MS) { g.locked = false; g.inside = null; g.outside = null; g.second = null; g.last = l.now; }
    }
  } else { g.locked = false; g.inside = null; g.outside = null; g.second = null; }
  if (g.second != null && l.now >= g.second) { if (l.now - g.second <= LATE_MS) tap = 'light'; g.second = null; }

  // The way: one deadline, moved when the band changes, never a queue.
  const watching = !live && g.band > NEAR;
  if (l.rough || g.locked || watching || g.band === INSIDE) { if (!g.locked && !l.rough) g.last = Math.max(g.last, l.now - BANDS[INSIDE - 1][1]); }
  else {
    // A band that came closer can put it in the past: then it is due since the last step, not missed.
    const due = g.last === -Infinity ? l.now : Math.max(g.last + BANDS[g.band][1], before);
    if (l.now >= due) { if (l.now - due <= LATE_MS) tap = 'light'; g.last = l.now - due <= LATE_MS ? due : l.now; }
  }

  // In words: the larger of the two errors, and the same one until the other clearly wins.
  if (g.locked) g.cue = 'locked';
  else if (watching && l.aim === 'opening') g.cue = 'watch';
  else {
    const x = Math.abs(l.right), y = Math.abs(l.up);
    if (l.height > OVERHEAD || l.pitch > OVERHEAD) g.axis = 'y'; // left and right mean nothing up there
    else if (fresh) g.axis = y > x ? 'y' : 'x';
    else if (g.axis === 'x' ? y > x + AXIS_DEG : x > y + AXIS_DEG) g.axis = g.axis === 'x' ? 'y' : 'x';
    if (x < BEHIND) g.side = l.right < 0 ? 'left' : 'right'; else if (fresh) g.side = 'right';
    g.cue = g.axis === 'x' ? g.side : l.up < 0 ? 'down' : 'up';
  }
  return { cue: g.cue, tap, error };
}
