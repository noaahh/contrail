// The phone's compass: where the back of the phone points, as a heading and pitch in degrees.
// Used by the sky view (scene.js, "Phone compass" setting) and by Outside mode.
import { direction, height, norm } from '../core/words.js';
import { wrap180 } from '../core/view.js';

const RAD = Math.PI / 180;

// alpha/beta/gamma are the W3C ZXY Euler angles; the back camera looks along the device's -z axis,
// rotated here into east/north/up. iOS reports webkitCompassHeading, used as the absolute alpha.
// trusted: the heading is a real compass heading, not a relative alpha (absolute: false) or one iOS
// itself calls poor (webkitCompassAccuracy, degrees, negative when invalid).
const COMPASS_SLOP = 25; // deg: a worse iOS compass is not worth turning by
export function fromEvent(e) {
  const ios = e.webkitCompassHeading != null;
  const alpha = ios ? 360 - e.webkitCompassHeading : e.alpha;
  if (alpha == null || e.beta == null || e.gamma == null) return null;
  const a = alpha * RAD, b = e.beta * RAD, g = e.gamma * RAD;
  const x = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const y = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  const z = -Math.cos(b) * Math.cos(g);
  const acc = e.webkitCompassAccuracy;
  const trusted = ios ? acc == null || (acc >= 0 && acc <= COMPASS_SLOP) : e.absolute !== false;
  return { heading: norm(Math.atan2(x, y) / RAD), pitch: Math.atan2(z, Math.hypot(x, y)) / RAD, trusted };
}

export const ORIENT_EVENT = typeof window !== 'undefined' && 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

// Can this browser give a compass at all? Needs a secure context (HTTPS or localhost).
export const compassPossible = () => typeof window !== 'undefined' && window.isSecureContext && 'DeviceOrientationEvent' in window;

// iOS asks the user first, and only from a tap. Elsewhere there is nothing to ask.
export async function askCompass() {
  if (!compassPossible()) return false;
  if (typeof DeviceOrientationEvent.requestPermission !== 'function') return true;
  return (await DeviceOrientationEvent.requestPermission().catch(() => 'denied')) === 'granted';
}

// cb({ heading, pitch }) on every reading; returns the unsubscribe.
export function watchCompass(cb) {
  const on = (e) => { const o = fromEvent(e); if (o) cb(o); };
  addEventListener(ORIENT_EVENT, on);
  return () => removeEventListener(ORIENT_EVENT, on);
}

// Outside mode: how to find a plane, one step at a time so it reads at a glance. With the compass,
// from where the back of the phone points: turn, then look up or down, then "Right there".
// Without, in absolute terms: face a direction, then look so high. Degrees go in steps of 5: the
// compass is not better than that, and steady numbers read faster.
// device: { heading, pitch } or null. Returns { step, action, amount, then, detail, found, turn, look }:
// step 'face' | 'turn' | 'look' | 'there', turn and look the raw degrees still to go (compass only).
const NEAR = 8;
const r5 = (d) => `${Math.round(Math.abs(d) / 5) * 5}°`;
export function guide(device, bearing, elevation) {
  if (!device) {
    return {
      step: 'face', action: `Face ${direction(bearing)}`, amount: null, then: `then look ${height(elevation)}`,
      detail: `${Math.round(norm(bearing))}° from north, ${Math.round(elevation)}° up`, found: false, turn: null, look: null,
    };
  }
  const turn = wrap180(bearing - device.heading), look = elevation - device.pitch;
  const facing = Math.abs(turn) <= NEAR, level = Math.abs(look) <= NEAR, up = look > 0 ? 'up' : 'down';
  const base = { detail: null, found: facing && level, turn, look };
  if (!facing) {
    const around = Math.abs(turn) > 150;
    return {
      ...base, step: 'turn', action: around ? 'Turn around' : `Turn ${turn < 0 ? 'left' : 'right'}`, amount: around ? null : r5(turn),
      then: level ? 'it is at this height' : `then look ${up} ${r5(look)}`,
    };
  }
  if (!level) return { ...base, step: 'look', action: `Look ${up}`, amount: r5(look), then: 'you are facing it' };
  return { ...base, step: 'there', action: 'Right there', amount: null, then: null };
}
