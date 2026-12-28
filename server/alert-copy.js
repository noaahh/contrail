// What a phone is told about a pass: the words of the alert, all of them, in one place, and the facts.
import { direction, height } from '../core/words.js';

const REASONS = { rare: 'Rare here.', new: 'A new type for you.', again: 'You’ve seen this plane before.' };
const FAR_S = 300; // a straight track says little about where a plane is after this long

// Where to look when it comes into sight, not where it is at its best.
function cue({ startBearing, startElevation }) {
  const how = height(startElevation).replace('about halfway up the sky', 'halfway up');
  return startElevation >= 70 ? `Look ${how}.` : `Look ${direction(startBearing)}, ${how}.`;
}

// pass: server/alerts.js, passOf() with reason and timeZone. Returns { title, body }.
export function passWords(pass, now = Date.now()) {
  const s = (pass.startAt - now) / 1000, city = pass.dest;
  if (s > FAR_S) {
    const at = new Intl.DateTimeFormat('en-GB', { timeZone: pass.timeZone, hour: '2-digit', minute: '2-digit' }).format(pass.startAt);
    return { title: `${pass.name} · May pass over home around ${at}`, body: `${cue(pass)} Its path may change.` };
  }
  const soon = s < 60, going = city && (soon ? `Heading to ${city}.` : `${city} bound.`);
  return {
    title: `${pass.name} over home in ${soon ? 'under a minute' : `about ${Math.round(s / 60)} min`}`,
    body: [cue(pass), REASONS[pass.reason] ?? going].filter(Boolean).join(' '),
  };
}

// The pass as clients get it: GET /api/alerts/:id and with the push itself. Bearing and elevation
// are for the best moment. Nothing about the device it went to.
export const alertView = ({ id, hex, name, callsign, registration, type, airline, origin, destination, originCity, destinationCity, startAt, bestAt, endAt, bearing, elevation }) =>
  ({ id, hex, name, callsign, registration, type, airline, origin, destination, originCity, destinationCity, startAt, bestAt, endAt, bearing, elevation });
