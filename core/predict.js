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
