import { bearing, distance } from './geo.js';

const R = 6371000, RAD = Math.PI / 180;

// Straight-line closest approach of an aircraft to home.
// ponytail: flat-earth local plane + constant track/speed; fine within ~100 km and a
// few minutes ahead, turns (approach patterns) will make far-out predictions drift.
// p: { lat, lon, alt (m), gs (m/s), track (deg), vs (m/s) }, home: { lat, lon, alt (m) }
export function closestApproach(home, p) {
  const x = (p.lon - home.lon) * RAD * R * Math.cos(home.lat * RAD);
  const y = (p.lat - home.lat) * RAD * R;
  const vx = p.gs * Math.sin(p.track * RAD), vy = p.gs * Math.cos(p.track * RAD);
  const v2 = vx * vx + vy * vy;
  const t = v2 ? -(x * vx + y * vy) / v2 : 0;
  const cx = x + vx * t, cy = y + vy * t;
  const dist = Math.hypot(cx, cy);
  // climbs and descents level off: extrapolate the vertical rate for 2 minutes at most
  const alt = Math.max(home.alt, p.alt + (p.vs || 0) * Math.max(-120, Math.min(t, 120)));
  return {
    t,
    dist,
    alt,
    bearing: (Math.atan2(cx, cy) / RAD + 360) % 360,
    elevation: Math.atan2(alt - home.alt, dist) / RAD,
  };
}

// Can you see it from the garden? Above minElev, not behind a BLOCKED sector
// ([fromDeg, toDeg, belowDeg], clockwise, may wrap through north) and, given hidden(bearing,
// elevation), not behind the hills either.
export function visible(bearing, elevation, minElev = 0, blocked = [], hidden = null) {
  if (elevation < minElev || hidden?.(bearing, elevation)) return false;
  return !blocked.some(([from, to, below]) => elevation < below
    && (from <= to ? bearing >= from && bearing <= to : bearing >= from || bearing <= to));
}

// Share of the origin -> destination leg flown, as distance flown over distance flown + left.
// Points are { lat, lon }; a plane off the great circle still lands between 0 and 1.
export function routeProgress(from, to, p) {
  const d = (a, b) => {
    const h = Math.sin((b.lat - a.lat) * RAD / 2) ** 2
      + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
    return Math.asin(Math.sqrt(h));
  };
  const done = d(from, p), left = d(p, to);
  return done + left ? done / (done + left) : 0;
}

// --- does the flight match the route on file for its callsign? ------------------------------------
// Routes come from the callsign alone and are sometimes last season's, or the leg before. These are
// cautious guesses from watching traffic, all here to be tuned. km, degrees, ft/min, feet.
export const ROUTE_FIT = {
  LEG_KM: 30,                       // a shorter leg says nothing
  DETOUR: 1.25, DETOUR_KM: 20,      // via the plane this much longer than direct, plus this much
  AWAY_DEG: 90, AWAY_FIXES: 2,      // flying this far off the way to the destination, so many fixes in a row
  NEAR_KM: 15,                      // this close to the destination any direction is an approach
  ARRIVAL_KM: 100, ARRIVAL_FT: 20000, ARRIVAL_FPM: 500, // holding and vectors: this close, below this, climbing no faster
  CLIMB_KM: 60, CLIMB_FPM: 1500,    // climbing like this so close to the destination
  ORIGIN_KM: 100, DESCENT_FPM: 500, // a departure: this close to the origin, sinking no faster than this
  FIXES: 3,                         // so many fitting fixes in a row until it fits again
};
// One fix more. was: what this returned for the last one (null before the first).
// from, to: { lat, lon } of the airports. p: { lat, lon, track (deg or null), vs (ft/min or null),
// altFt, turning }. The answer's `fit`: 'ok', 'position', 'away', 'climbing', or null: cannot be told.
export function routeFit(was, from, to, p) {
  const K = ROUTE_FIT, s = { fit: null, good: K.FIXES, away: 0, descended: false, ...was };
  const at = (x) => x && Number.isFinite(x.lat) && Number.isFinite(x.lon);
  const known = at(from) && at(to) && at(p), leg = known ? distance(from, to) / 1000 : 0;
  const done = known ? distance(from, p) / 1000 : 0, left = known ? distance(p, to) / 1000 : 0;
  if (known && left < K.CLIMB_KM && p.vs <= -K.DESCENT_FPM) s.descended = true;
  const fit = one();
  if (fit !== 'away') s.away = 0; else s.away++;
  if (fit === 'ok') { s.good = Math.min(K.FIXES, s.good + 1); if (s.good >= K.FIXES) s.fit = 'ok'; }
  else {
    s.good = 0;
    if (fit && (fit !== 'away' || s.away >= K.AWAY_FIXES)) s.fit = fit;
    else if (s.fit === 'ok') s.fit = null; // what did not fit stays that way until it fits again
  }
  return s;

  function one() {
    if (leg < K.LEG_KM || p.turning || p.track == null) return null;
    // Out of the origin a plane goes wherever the runway points, and climbs.
    if (done < K.ORIGIN_KM && !(p.vs <= -K.DESCENT_FPM)) return 'ok';
    if (done + left > leg * K.DETOUR + K.DETOUR_KM) return 'position';
    // Down there before: a go-around climbs too.
    if (p.vs >= K.CLIMB_FPM && left < K.CLIMB_KM && done > left) return s.descended ? null : 'climbing';
    if (left > K.NEAR_KM && Math.abs(((p.track - bearing(p, to) + 540) % 360) - 180) > K.AWAY_DEG) {
      const arriving = left < K.ARRIVAL_KM && p.altFt < K.ARRIVAL_FT && !(p.vs > K.ARRIVAL_FPM);
      return arriving || s.descended ? null : 'away';
    }
    return 'ok';
  }
}
