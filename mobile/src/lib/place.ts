import { distance, GOOD_ACCURACY_M, nextDevicePlace } from '@core/place.js';

// Where you are looking from: home as the server is set up (its exact point, eye height and blocked
// sectors), or where the phone is. null is home. core/place.js standing() turns it into a scene.
export type Place = { kind: 'device'; lat: number; lon: number; accuracy: number; at: number };
export type Fix = { lat: number; lon: number; accuracy: number };

// Home begins closer than it ends, so standing at its edge does not switch back and forth.
export const HOME_IN_M = 150, HOME_OUT_M = 300;

// The place for a fresh fix. A fix that is not sure enough changes nothing.
export function choosePlace(fix: Fix | null, home: { lat: number; lon: number }, previous: Place | null, now: number): Place | null {
  if (!fix || !(fix.accuracy <= GOOD_ACCURACY_M)) return previous;
  const d = distance(home, fix);
  // Leaving home takes more than the fix's own error.
  if (d < (previous ? HOME_IN_M : HOME_OUT_M + fix.accuracy)) return null;
  return (nextDevicePlace(previous, fix, now) as Place | null) ?? previous;
}
