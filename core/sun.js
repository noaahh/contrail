// Where the sun is, and when it rises, sets and how dark the twilight gets, for one place. The
// usual low-precision formulas (as in the Astronomical Almanac, and suncalc): good to a minute or
// two, which is plenty for "sunset at 16:32". Times are epoch ms, angles degrees.
import { R_EARTH } from './geo.js';
import { DAY_MS } from './time.js';

const RAD = Math.PI / 180, J1970 = 2440588, J2000 = 2451545, J0 = 0.0009;
export const SUN_R = 0.27 * RAD; // its radius in the sky
const OBLIQUITY = 23.4397 * RAD;

const toDays = (ms) => ms / DAY_MS - 0.5 + J1970 - J2000;
const fromJulian = (j) => (j + 0.5 - J1970) * DAY_MS;

function sunCoords(d) {
  const M = (357.5291 + 0.98560028 * d) * RAD; // mean anomaly
  const C = (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) * RAD;
  const L = M + C + 102.9372 * RAD + Math.PI; // ecliptic longitude
  const dec = Math.asin(Math.sin(OBLIQUITY) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(OBLIQUITY), Math.cos(L));
  return { M, L, dec, ra };
}

// The sun seen from lat/lon at time ms: altitude above the horizon and azimuth from north.
export function sunPosition(ms, lat, lon) {
  const d = toDays(ms), phi = lat * RAD, { dec, ra } = sunCoords(d);
  const H = (280.16 + 360.9856235 * d) * RAD + lon * RAD - ra; // local hour angle
  const altitude = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const azimuth = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { altitude: altitude / RAD, azimuth: ((azimuth / RAD + 180) % 360 + 360) % 360 };
}

// The altitudes that name the parts of the day. Sunrise and sunset: the top of the disc on the
// horizon, with refraction.
export const HORIZON = { sun: -0.833, civil: -6, nautical: -12, astronomical: -18 };

// Sunrise, sunset and the three twilights on the day around `ms` (pass local noon). A time the sun
// never reaches that day (polar night, midnight sun, a summer night that never gets fully dark) is
// null.
export function sunTimes(ms, lat, lon) {
  const lw = -lon * RAD, phi = lat * RAD;
  const n = Math.round(toDays(ms) - J0 - lw / (2 * Math.PI));
  const transit = (angle) => J0 + (angle + lw) / (2 * Math.PI) + n;
  const { M, L, dec } = sunCoords(transit(0));
  const julian = (ds) => J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const noon = julian(transit(0));
  const pair = (h) => {
    const cosW = (Math.sin(h * RAD) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
    if (cosW < -1 || cosW > 1) return [null, null];
    const set = julian(transit(Math.acos(cosW)));
    return [fromJulian(noon - (set - noon)), fromJulian(set)];
  };
  const [sunrise, sunset] = pair(HORIZON.sun), [civilDawn, civilDusk] = pair(HORIZON.civil);
  const [nauticalDawn, nauticalDusk] = pair(HORIZON.nautical), [astroDawn, astroDusk] = pair(HORIZON.astronomical);
  return { noon: fromJulian(noon), sunrise, sunset, civilDawn, civilDusk, nauticalDawn, nauticalDusk, astroDawn, astroDusk };
}

// Is a plane altM above the ground still in sunlight while the sun (sunAlt, seen from the ground)
// has set? From up there the horizon dips by acos(R / (R + h)), so the sun is still seen that much
// further below the ground's horizon.
export const dipDeg = (h) => Math.acos(R_EARTH / (R_EARTH + h)) / RAD;
export function sunlitAbove(sunAlt, altM) {
  if (sunAlt >= HORIZON.sun || altM <= 0) return false;
  return sunAlt > HORIZON.sun - dipDeg(altM);
}

// The line for Tonight: when it gets dark (nautical dusk: dark enough that planes are their
// lights), or when it gets light again. today and tomorrow are sunTimes(); fmt formats epoch ms.
export function twilightLine(today, tomorrow, now, fmt) {
  const dark = today.nauticalDusk;
  if (today.sunrise == null && today.sunset == null) {
    return today.civilDawn == null ? 'The sun stays below the horizon all day.' : 'The sun does not rise today; there is some twilight around noon.';
  }
  if (today.sunset == null) return 'The sun does not set tonight.';
  if (today.sunrise != null && now < today.sunrise) return `Sunrise at ${fmt(today.sunrise)}.`;
  if (now < today.sunset) {
    return dark ? `Sunset at ${fmt(today.sunset)}, dark from ${fmt(dark)}.` : `Sunset at ${fmt(today.sunset)}; it does not get fully dark tonight.`;
  }
  if (dark && now < dark) return `The sun set at ${fmt(today.sunset)}; dark from ${fmt(dark)}.`;
  return tomorrow.sunrise != null ? `Sunrise tomorrow at ${fmt(tomorrow.sunrise)}.` : 'The sun does not rise tomorrow.';
}
