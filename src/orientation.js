// The phone's compass: where the back of the phone points, as a heading and pitch in degrees.
// Used by the sky view (scene.js, "Phone compass" setting) and by Outside mode.
import { direction, height, norm } from './words.js';
import { wrap180 } from './view.js';

const RAD = Math.PI / 180;

// alpha/beta/gamma are the W3C ZXY Euler angles; the back camera looks along the device's -z axis,
// rotated here into east/north/up. iOS reports webkitCompassHeading, used as the absolute alpha.
export function fromEvent(e) {
  const alpha = e.webkitCompassHeading != null ? 360 - e.webkitCompassHeading : e.alpha;
  if (alpha == null || e.beta == null || e.gamma == null) return null;
  const a = alpha * RAD, b = e.beta * RAD, g = e.gamma * RAD;
  const x = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
  const y = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  const z = -Math.cos(b) * Math.cos(g);
  return { heading: norm(Math.atan2(x, y) / RAD), pitch: Math.atan2(z, Math.hypot(x, y)) / RAD };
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

// Outside mode: how to find a plane. With the compass, relative to where the phone points
// ("40° right", "up 20°"); without, in absolute terms ("south east, 135°", "60° up").
// device: { heading, pitch } or null.
export function guide(device, bearing, elevation) {
  if (!device) {
    return {
      turn: { label: 'Look', value: cap(direction(bearing)), detail: `${Math.round(norm(bearing))}° from north` },
      look: { label: 'Up', value: `${Math.round(elevation)}°`, detail: height(elevation) },
      found: false,
    };
  }
  const turn = Math.round(wrap180(bearing - device.heading)), look = Math.round(elevation - device.pitch);
  const found = Math.abs(turn) <= 8 && Math.abs(look) <= 8;
  return {
    turn: { label: 'Turn', value: Math.abs(turn) <= 8 ? 'Ahead' : `${Math.abs(turn)}° ${turn < 0 ? 'left' : 'right'}`, deg: turn },
    look: { label: look >= 0 ? 'Look up' : 'Look down', value: Math.abs(look) <= 8 ? 'Right there' : `${Math.abs(look)}°`, deg: look },
    found,
  };
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
