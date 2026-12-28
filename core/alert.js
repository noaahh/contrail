// A tapped alert, the rules both apps follow (src/home-alert.js, mobile/src/lib/alert.ts): the pass
// it was about, found again among the planes of the sky.
import { compatibleFlight } from './sightings.js';

export const ALERT_ID = /^[\w-]{1,64}$/;            // the server's ids
export const LOCATE_MS = 6000, LOOK_MS = 20000;     // how long to wait for a position, and for the plane

// The very pass, not the aircraft's next flight. x: a plane, with the time of its best moment
// (window.best, seconds from now) or of its coming into view (opening.at) when one is known.
const SAME_MS = 10 * 60000;
export function samePass(pass, x, now = Date.now()) {
  if (!pass || !x || !compatibleFlight(pass, x) || now > pass.endAt + SAME_MS) return false;
  if (x.window) return Math.abs(now + x.window.best * 1000 - pass.bestAt) <= SAME_MS;
  if (x.opening) return Math.abs(x.opening.at - pass.startAt) <= SAME_MS;
  return now >= pass.startAt - SAME_MS;
}
