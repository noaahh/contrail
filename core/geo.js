// Where things are relative to your eye: WGS84 positions (ellipsoidal heights, like ADS-B
// alt_geom) to east, north, up metres from the observer. The earth's curvature comes with it:
// a plane 100 km out at 10 km sits lower in the sky than on a flat earth.
export const NM = 1852;           // metres in a nautical mile
export const FT = 0.3048;          // metres in a foot
export const R_EARTH = 6371000;   // metres, as a sphere
const RAD = Math.PI / 180, A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F);

export function ecef(lat, lon, h, out = [0, 0, 0]) {
  const p = lat * RAD, l = lon * RAD, sp = Math.sin(p), cp = Math.cos(p);
  const n = A / Math.sqrt(1 - E2 * sp * sp);
  out[0] = (n + h) * cp * Math.cos(l); out[1] = (n + h) * cp * Math.sin(l); out[2] = (n * (1 - E2) + h) * sp;
  return out;
}

// The observer at lat, lon, h (ellipsoidal metres). toEnu(lat, lon, h, out) -> [east, north, up].
export function createFrame(lat, lon, h) {
  const o = ecef(lat, lon, h), p = lat * RAD, l = lon * RAD, sp = Math.sin(p), cp = Math.cos(p), sl = Math.sin(l), cl = Math.cos(l);
  const e = [-sl, cl, 0], n = [-sp * cl, -sp * sl, cp], u = [cp * cl, cp * sl, sp], tmp = [0, 0, 0];
  return {
    lat, lon, h,
    toEnu(la, lo, hh, out = [0, 0, 0]) {
      ecef(la, lo, hh, tmp);
      const x = tmp[0] - o[0], y = tmp[1] - o[1], z = tmp[2] - o[2];
      out[0] = e[0] * x + e[1] * y; out[1] = n[0] * x + n[1] * y + n[2] * z; out[2] = u[0] * x + u[1] * y + u[2] * z;
      return out;
    },
  };
}

// A point d metres from (lat, lon) towards bearing (deg), on the sphere: fine for runway lines.
export function along(lat, lon, bearing, d) {
  const b = bearing * RAD, k = d / R_EARTH, p = lat * RAD;
  const p2 = Math.asin(Math.sin(p) * Math.cos(k) + Math.cos(p) * Math.sin(k) * Math.cos(b));
  const l2 = lon * RAD + Math.atan2(Math.sin(b) * Math.sin(k) * Math.cos(p), Math.cos(k) - Math.sin(p) * Math.sin(p2));
  return { lat: p2 / RAD, lon: l2 / RAD };
}

// Great-circle distance in metres between { lat, lon }: places can be a continent apart.
export function distance(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

// The bearing (deg, 0 to 360) in which the great circle from a to b starts.
export function bearing(a, b) {
  const p = a.lat * RAD, q = b.lat * RAD, l = (b.lon - a.lon) * RAD;
  return (Math.atan2(Math.sin(l) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(l)) / RAD + 360) % 360;
}
