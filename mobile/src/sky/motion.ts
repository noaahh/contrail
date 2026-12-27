import { wrap180 } from '@core/view.js';
import type { Access } from '../state/location';
import { knownAway, quick, type Point, type Where } from '../lib/place';
import { between, clamp, FOV, PITCH, wrap360, type View } from './camera';

// The sky turning with the phone while you only look around: comfortable, always level, and never an
// aim. Find and Identify have their own, exact way (find/). One step per frame on the UI thread.

// Everything there is to tune on a real iPhone. Degrees, milliseconds, degrees per second.
export const TUNE = {
  FLOOR: PITCH, CEILING: 78,                 // how high the middle of the view goes, whatever the phone does
  HOLD_UP: 75, RELEASE_UP: 65,               // pointed overhead: the heading stands still
  HOLD_DOWN: -70, RELEASE_DOWN: -60,         // flat on a table: heading and height stand still
  RELEASE_MS: 300, CATCH_DPS: 90, CAUGHT: 1, // back from either: after this long, at most this fast, until this close
  BLEND_MS: 280,                             // from what was shown to where the phone points
  SMOOTH_MS: 100,
  REST_DEG: 0.35, REST_DPS: 1.5, REST_MS: 700, // calmer than this for so long: nothing moves
  WAKE_DEG: 1, WAKE_DPS: 4, WAKE_MS: 80,       // moved this far from there, or turned this fast for so long: on again
  COMPASS_DEG: 50,                           // expo-location's levels 1 to 3; Find and Identify ask for 20
  UNSURE_MS: 2000, GIVE_UP_MS: 8000,         // until "Compass uncertain", and until "Retry compass"
  LOW_TURN_MS: 32, IDLE_MS: 100, LOW_IDLE_MS: 200, // between two pictures: low power turning, at rest, both
};

export type Motion = {
  view: View;                 // what is shown
  hold: 'up' | 'down' | null; release: number | null; catching: boolean;
  lost: boolean;              // no compass to go by, or not yet
  blend: { from: View; since: number } | null;
  rest: boolean; calm: number | null; stir: number | null;
};
export const newMotion = (view: View): Motion => { 'worklet'; return { view, hold: null, release: null, catching: false, lost: true, blend: null, rest: false, calm: null, stir: null }; };
export type Turn = {
  now: number; dt: number;
  p: number;                  // how high the back of the phone points
  heading: number; rate: number;
  ok: boolean;                // the compass can be believed
  still: boolean;             // Reduce Motion: no blending
};

const pitchOf = (p: number) => { 'worklet'; return clamp(p, TUNE.FLOOR, TUNE.CEILING); };

// Where the sky looks now. The same object as before when nothing moved.
export function turn(m: Motion, r: Turn): View {
  'worklet';
  if (!r.ok) { m.lost = true; m.blend = null; m.rest = false; m.calm = null; m.stir = null; m.release = null; return m.view; }
  if (r.p >= TUNE.HOLD_UP) { m.hold = 'up'; m.release = null; }
  else if (r.p <= TUNE.HOLD_DOWN) { m.hold = 'down'; m.release = null; }
  else if (m.hold) {
    if (m.hold === 'up' ? r.p <= TUNE.RELEASE_UP : r.p >= TUNE.RELEASE_DOWN) {
      m.release ??= r.now;
      if (r.now - m.release >= TUNE.RELEASE_MS) { m.hold = null; m.release = null; m.catching = !r.still; if (r.still) m.lost = true; }
    } else m.release = null;
  }
  const to: View = { heading: m.hold ? m.view.heading : wrap360(r.heading), pitch: m.hold === 'down' ? m.view.pitch : pitchOf(r.p), fov: FOV };

  // The compass is there, or there again: over to it once, or at once.
  if (m.lost) {
    m.lost = false; m.catching = false; m.rest = false;
    if (r.still) { m.view = to; return m.view; }
    m.blend = { from: m.view, since: r.now };
  }
  if (m.blend) {
    const k = Math.min(1, (r.now - m.blend.since) / TUNE.BLEND_MS);
    m.view = between(m.blend.from, to, 1 - (1 - k) ** 3);
    if (k >= 1) m.blend = null;
    return m.view;
  }

  const dh = wrap180(to.heading - m.view.heading), dp = to.pitch - m.view.pitch;
  if (m.rest) {
    if (r.rate > TUNE.WAKE_DPS) m.stir ??= r.now; else m.stir = null;
    if (Math.max(Math.abs(dh), Math.abs(dp)) <= TUNE.WAKE_DEG && !(m.stir != null && r.now - m.stir >= TUNE.WAKE_MS)) return m.view;
    m.rest = false; m.calm = null; m.stir = null;
  }
  const gain = 1 - Math.exp(-r.dt / TUNE.SMOOTH_MS), most = m.catching ? (TUNE.CATCH_DPS * r.dt) / 1000 : 360;
  const h = clamp(dh * gain, -most, most), p = clamp(dp * gain, -most, most);
  if (Math.abs(dh) <= TUNE.CAUGHT) m.catching = false;
  m.view = { heading: wrap360(m.view.heading + h), pitch: m.view.pitch + p, fov: FOV };
  if (Math.abs(dh - h) < TUNE.REST_DEG && Math.abs(dp - p) < TUNE.REST_DEG && r.rate < TUNE.REST_DPS) {
    m.calm ??= r.now;
    if (r.now - m.calm >= TUNE.REST_MS) m.rest = true;
  } else m.calm = null;
  return m.view;
}

// What there is to say about the compass. 'none': there never was a reading.
export type Compass = 'waiting' | 'on' | 'unsure' | 'none';
export type Watch = { began: number | null; bad: number | null; said: Compass };
export const newWatch = (): Watch => { 'worklet'; return { began: null, bad: null, said: 'waiting' }; };
export function report(w: Watch, now: number, ok: boolean, poseAt: number): Compass {
  'worklet';
  w.began ??= now;
  if (ok) { w.bad = null; w.said = 'on'; return w.said; }
  w.bad ??= now;
  if (Number.isNaN(poseAt)) { if (now - w.began >= TUNE.GIVE_UP_MS) w.said = 'none'; } else if (now - w.bad >= TUNE.UNSURE_MS) w.said = 'unsure';
  return w.said;
}

// Whether the sensors run at all, and what the control on the sky offers. Following is on unless it
// was switched off; everything else here only suspends it.
export type Wish = {
  follow: boolean | null; access: Access['status'];
  manual: boolean;            // a view that is not from where you are, or no compass in this phone
  hidden: boolean;            // something covers the sky, something else points, or the app is not in front
  paused: boolean;            // by hand
  aside: boolean;             // the view belongs to the chosen plane
  gaveUp: boolean;            // there was no reading at all
};
export type Control = 'recentre' | 'ask' | 'location' | 'retry' | 'resume' | 'pause' | null;
export function motionOf(w: Wish): { run: boolean; control: Control } {
  const control: Control = w.follow === false || w.manual ? 'recentre' : w.access === 'checking' ? null : w.access === 'unknown' ? 'ask' : w.access !== 'granted' ? 'location'
    : w.gaveUp ? 'retry' : w.paused || w.aside ? 'resume' : 'pause';
  return { control, run: control === 'pause' && !w.hidden };
}
// Looking somewhere you are not, or going too fast.
export const elsewhere = (w: Where, home: Point) => w.place.kind === 'picked' || quick(w) || (w.place.kind === 'home' && w.place.why === 'chosen' && knownAway(w, home));
