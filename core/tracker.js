// The aircraft around one place: where each one is now, what it is called, when you can see it, and
// which ones pass over. Fed with the server's snapshots; nothing here draws, fetches or reads a
// clock. The web scene (src/scene.js), the server (server/overhead.js) and the phone each run one.
import { closestApproach, routeFit, routeProgress, visible } from './predict.js';
import { viewingWindow, keepPass } from './windows.js';
import { addFix, createTrail } from './trail.js';
import { azOf, elOf } from './projection.js';
import { createFrame, FT, R_EARTH as R } from './geo.js';
import { NO_GEOID } from './geoid.js';
import { flatHorizon, hiddenBy, refractionLift } from './horizon.js';
import { wayAcross } from './in-sight.js';
import { aircraftName } from './words.js';
import { sunlitAbove } from './sun.js';

export const STALE_MS = 60000; // drop a plane whose last position is older than this
export const PASS_KM = 8;
export const PASS_HORIZON_S = 20 * 60;
export const TURN_DEG_S = 0.5; // a faster track change is a turn: its straight-line prediction won't hold
const APPROX_S = 5 * 60; // passes further out than this (by their best moment) are shown as approximate
const MAX_PASSES = 12; // the next card, its list and Tonight show no more
// New fixes don't snap: the gap between the old prediction and the new fix fades out over
// BLEND_MS. Big gaps (stale data, bad fix) snap anyway.
const BLEND_MS = 2000;

const KT = 0.514444, FPM = 0.00508;
const RAD = Math.PI / 180;

// Where fix f is dt seconds on, flying straight. result: reused when given.
export function advance(f, dt, result = {}) {
  const d = f.gs * dt, tr = f.track * RAD;
  result.lat = f.lat + (d * Math.cos(tr) / R) / RAD;
  result.lon = f.lon + (d * Math.sin(tr) / (R * Math.cos(f.lat * RAD))) / RAD;
  result.alt = f.alt + f.vs * dt;
  result.gs = f.gs; result.track = f.track; result.vs = f.vs; result.t = f.t; result.known = f.known;
  return result;
}
export const reckon = (f, ms, result) => advance(f, Math.min((ms - f.t) / 1000, 60), result);

// a: an aircraft from the server (server/aircraft.js). a.pos_at: when the position was measured
// (epoch ms). Missing speed or track: the plane is where it is but not moved or predicted (known: false).
export function toFix(a, geoid = NO_GEOID) {
  if (a.alt_baro === 'ground') return null;
  const gs = a.gs, track = a.track ?? a.true_heading;
  // alt_geom is above the WGS84 ellipsoid. alt_baro is pressure altitude, taken as above sea
  // level: off by about 8 m per hPa the local QNH differs from 1013, and with temperature.
  const fix = {
    lat: a.lat, lon: a.lon,
    alt: Number.isFinite(a.alt_geom) ? a.alt_geom * FT : a.alt_baro * FT + geoid.undulation(a.lat, a.lon),
    known: Number.isFinite(gs) && Number.isFinite(track),
    gs: Number.isFinite(gs) ? gs * KT : 0,
    track: Number.isFinite(track) ? track : 0,
    vs: (a.geom_rate ?? a.baro_rate ?? 0) * FPM,
    t: a.pos_at,
  };
  return [fix.lat, fix.lon, fix.alt, fix.vs, fix.t].every(Number.isFinite) ? fix : null;
}

const callsign = (a) => a.flight?.trim() || a.r || a.hex;
const level = (a, fix) => typeof a.alt_baro === 'number'
  ? (a.alt_baro >= 10000 ? `FL${Math.round(a.alt_baro / 100)}` : `${(Math.round(a.alt_baro / 100) * 100).toLocaleString('en')} ft`)
  : `${(Math.round(fix.alt / FT / 100) * 100).toLocaleString('en')} ft GPS`;
const leg = (r) => (r && r !== 'error' && r.origin ? `${r.origin.code} → ${r.destination.code}` : null);
const latLon = (a) => ({ lat: a.lat, lon: a.lon });
const r1 = (v) => Math.round(v * 10) / 10;

// location: { lat, lon, alt (m above sea level, or null), eyeHeightM }. blocked: config `blocked`.
// onRemove(hex): called just before a plane is dropped. All times are epoch ms given by the caller.
export function createTracker({ location, blocked = [], geoid = NO_GEOID, onRemove = () => {} }) {
  const EYE = location.eyeHeightM ?? 1.7;
  // Home, and the observer's frame: east, north, up from the eye, ellipsoidal heights like
  // ADS-B alt_geom. The ground height comes with the horizon (elevation tiles); until then,
  // location.alt (or sea level).
  const home = { lat: location.lat, lon: location.lon, alt: 0 };
  let ground, obs, horizon = flatHorizon(EYE), horizonVersion = 0;
  // hex -> { hex, fix, ac, now, enu, az, el, dist, hd, turn, trail, vel, name, dest, ... }
  const planes = new Map();
  let sources = [];
  // Origin/destination per callsign, from the server's snapshot (server/app.js): undefined =
  // pending, null = not on file (or no callsign), 'error' = lookup failed, retried by the server.
  const routes = new Map();
  const route = (cs) => (cs ? routes.get(cs) : null);

  function setGround(g) {
    ground = g;
    home.alt = g + EYE;
    obs = createFrame(home.lat, home.lon, home.alt);
    for (const p of planes.values()) { p.ms = undefined; for (const t of p.trail.points) obs.toEnu(t.lat, t.lon, t.alt, t.v); }
  }
  setGround((location.alt ?? 0) + geoid.undulation(home.lat, home.lon));

  // p with its position, direction and distance at ms. Runs per plane and frame: reuses p's objects.
  function live(p, ms) {
    if (p.ms === ms) return p;
    p.ms = ms;
    p.now = reckon(p.fix, ms, p.now);
    const k = p.corr ? 1 - (ms - p.corr.t0) / BLEND_MS : 0;
    if (k > 0) { p.now.lat += p.corr.lat * k; p.now.lon += p.corr.lon * k; p.now.alt += p.corr.alt * k; }
    const v = obs.toEnu(p.now.lat, p.now.lon, p.now.alt, p.enu ??= [0, 0, 0]);
    p.hd = Math.hypot(v[0], v[1]); p.dist = Math.hypot(p.hd, v[2]);
    p.az = azOf(v[0], v[1]); p.el = elOf(...v) + refractionLift(p.hd);
    return p;
  }

  function add(hex) {
    // strong, dot, rot: for whoever draws it; here so every plane keeps one shape.
    const p = { hex, trail: createTrail(), strong: false, dot: false, rot: 0, vel: [0, 0, 0] };
    planes.set(hex, p);
    return p;
  }
  function remove(hex) {
    onRemove(hex);
    planes.delete(hex);
  }

  // The plain name ("Swiss A220") and destination, again only when what they are made of changed.
  function nameOf(p) {
    const a = p.ac, cs = a.flight?.trim(), r = route(cs), m = p.meta?.aircraft;
    const airline = r && r !== 'error' ? r.airline : null, type = a.t ?? m?.icaoType;
    const key = `${cs}|${airline}|${type}|${a.model}|${a.r}`;
    if (key === p.nameKey) return;
    p.nameKey = key;
    p.name = aircraftName({ callsign: cs, airline, type, model: a.model ?? (m?.type && `${m.manufacturer ?? ''} ${m.type}`.trim()), desc: a.desc, registration: a.r ?? m?.registration });
    p.dest = (r && r !== 'error' && r.destination?.city) || null;
  }

  function updatePlane(p, a, fix, t) {
    p.ac = a;
    nameOf(p);
    if (p.fix && fix.t <= p.fix.t) return; // same position as last time: no new trail point
    if (p.fix) {
      const was = reckon(p.fix, t), is = reckon(fix, t);
      const corr = { lat: was.lat - is.lat, lon: was.lon - is.lon, alt: was.alt - is.alt, t0: t };
      p.corr = Math.abs(corr.lat) + Math.abs(corr.lon) < 0.05 ? corr : undefined; // ~5 km
      const dt = (fix.t - p.fix.t) / 1000;
      p.turn = p.fix.known && fix.known ? Math.abs(((fix.track - p.fix.track + 540) % 360) - 180) / dt : 0; // deg/s
    }
    p.fix = fix;
    p.vel[0] = fix.gs * Math.sin(fix.track * RAD); p.vel[1] = fix.gs * Math.cos(fix.track * RAD); p.vel[2] = fix.vs;
    const v = obs.toEnu(fix.lat, fix.lon, fix.alt);
    addFix(p.trail, fix, { x: v[0], y: v[1], z: v[2], v, lat: fix.lat, lon: fix.lon, alt: fix.alt });
    fitRoute(p);
    p.ms = undefined;
    live(p, t);
  }

  // Whether the route on file for its callsign is where this plane is flying: one step per fix.
  function fitRoute(p) {
    const a = p.ac, cs = a.flight?.trim(), r = route(cs), on = r && r !== 'error' && r.origin && r.destination;
    const key = on ? `${cs}|${r.origin.code}|${r.destination.code}` : null;
    if (p.fitKey !== key) { p.fitKey = key; p.fit = null; }
    if (on) p.fit = routeFit(p.fit, r.origin, r.destination, { lat: p.fix.lat, lon: p.fix.lon, track: p.fix.known ? p.fix.track : null, vs: a.baro_rate ?? a.geom_rate ?? null, altFt: p.fix.alt / FT, turning: p.turn > TURN_DEG_S });
  }

  // A snapshot from the server ({ ac, sources }, enriched with routes and models): moves, adds and
  // removes planes.
  function update(snapshot, t) {
    const seen = new Set();
    sources = snapshot.sources ?? [];
    routes.clear();
    for (const a of snapshot.ac) {
      const fix = toFix(a, geoid);
      if (!fix) continue;
      seen.add(a.hex);
      if (a.flight?.trim()) routes.set(a.flight.trim(), a.route);
      updatePlane(planes.get(a.hex) ?? add(a.hex), a, fix, t);
    }
    for (const hex of [...planes.keys()]) if (!seen.has(hex)) remove(hex);
  }

  // Planes whose feed has gone quiet.
  function prune(t) {
    for (const [hex, p] of planes) if (t - p.fix.t > STALE_MS) remove(hex);
  }

  const here = (p) => closestApproach(home, { ...p.now, gs: 0 }); // where it is now, seen from the garden

  // The pass's viewing window (windows.js), sampled once per fix and again when the hills, minElev
  // or the ground height change, kept in epoch ms and given out in seconds from t. null for a
  // turning plane (its straight track is fiction) and once the window is over.
  function windowOf(p, t, minElev, see) {
    if (p.turn > TURN_DEG_S) return null;
    const key = `${p.fix.t} ${horizonVersion} ${minElev} ${home.alt}`;
    if (p.winKey !== key) {
      p.winKey = key;
      const from = Math.max(0, (t - p.fix.t) / 1000);
      const w = viewingWindow(home, p.fix, see, { from, to: from + PASS_HORIZON_S, minElev });
      p.win = w && { ...w, start: p.fix.t + w.start * 1000, end: p.fix.t + w.end * 1000, best: p.fix.t + w.best * 1000 };
    }
    const w = p.win, s = (ms) => Math.max(0, Math.floor((ms - t) / 1000));
    return w && w.end > t ? { start: s(w.start), end: s(w.end), best: s(w.best), elevation: r1(w.elevation), bearing: r1(w.bearing),
      startElevation: r1(w.startElevation), startBearing: r1(w.startBearing) } : null;
  }

  const passRow = (p, c, n, w, sunAlt) => {
    const a = p.ac, r = route(a.flight?.trim());
    return {
      hex: a.hex, name: p.name, dest: p.dest, callsign: callsign(a), type: a.t ?? null, registration: a.r ?? null,
      airline: (r && r !== 'error' && r.airline) || null, aircraft: a.model ?? a.desc ?? null, leg: leg(r),
      t: Math.floor(c.t), dist: Math.round(c.dist), bearing: r1(c.bearing), elevation: r1(c.elevation), alt: Math.round(c.alt),
      track: p.fix.track, origin: r?.origin && r.origin.code, destination: r?.destination && r.destination.code,
      originCity: r?.origin?.city, destinationCity: r?.destination?.city,
      from: r1(n.bearing), nowDist: Math.round(n.dist), nowElev: r1(n.elevation),
      turning: p.turn > TURN_DEG_S, approx: (w ? w.best : c.t) > APPROX_S || p.turn > TURN_DEG_S,
      sunlit: sunlitAbove(sunAlt, c.alt - ground),
      ...(w && { window: w }),
    };
  };

  // Can you see a point of the sky from here: above minElev, clear of the blocked sectors and the hills.
  const seeFrom = (minElev) => (bearing, elevation, dist) => visible(bearing, elevation, minElev, blocked, (b, e) => !!hiddenBy(horizon, [], b, e, dist));

  // When one plane is well up in your sky on its way on, a pass or not: { window (as in a row, or null),
  // way: where it stands in the sky from now until it is gone again, `t` in s from t }. null while its
  // way on is not known.
  const WAY_S = 300;
  function ahead(hex, t, minElev) {
    const p = planes.get(hex);
    if (!p?.now || !p.fix.known || p.turn > TURN_DEG_S) return null;
    const window = windowOf(p, t, minElev, seeFrom(minElev));
    return { window, way: wayAcross(home, p.now, 0, Math.max(WAY_S, window?.end ?? 0)) };
  }

  // The sky at t: every plane as { p, c: its closest approach, n: where it is now }, and the passes
  // over home as rows. minElev: deg, lower does not count as seen. sunAlt: deg, for `sunlit`.
  function look(t, { minElev, sunAlt }) {
    const see = seeFrom(minElev);
    prune(t);
    for (const p of planes.values()) live(p, t);
    const all = [...planes.values()].filter((p) => p.now).map((p) => ({ p, c: closestApproach(home, p.now), n: here(p) }));
    // A pass comes within PASS_KM and can be seen for a while on the way (its window), or at
    // least at its closest. In order of the best projected view.
    const passes = all
      .filter(({ p, c }) => p.fix.known && c.t > -300 && c.t < PASS_HORIZON_S && c.dist < PASS_KM * 1000)
      .map((x) => ({ ...x, w: windowOf(x.p, t, minElev, see) }))
      .filter(({ c, w }) => keepPass(c, w, see))
      .sort((a, b) => (a.w?.best ?? a.c.t) - (b.w?.best ?? b.c.t))
      .slice(0, MAX_PASSES)
      .map(({ p, c, n, w }) => passRow(p, c, n, w, sunAlt));
    return { all, passes };
  }

  // One plane in full, for its card, as of the last live(). null when there is no such plane.
  function snapshot(hex) {
    const p = planes.get(hex);
    if (!p?.now) return null;
    const a = p.ac, now = p.now, m = p.meta?.aircraft, r = route(a.flight?.trim());
    const c = p.fix.known ? closestApproach(home, now) : null, h = here(p);
    const end = (x) => ({ code: x.code, city: x.city });
    return {
      hex: a.hex, name: p.name, dest: p.dest, callsign: callsign(a), type: a.t ?? m?.icaoType, registration: a.r ?? m?.registration,
      squawk: a.squawk, airline: (r && r !== 'error' && r.airline) || null,
      aircraft: a.model ?? (m?.type ? `${m.manufacturer ?? ''} ${m.type}`.trim() : a.desc),
      photo: m?.photo, metaStatus: p.meta?.status ?? 'pending', source: a.src, own: !!sources.find((s) => s.id === a.src)?.own,
      route: r === 'error' ? 'error' : r && {
        origin: end(r.origin), destination: end(r.destination),
        progress: routeProgress(latLon(r.origin), latLon(r.destination), now),
        fit: p.fit?.fit ?? null, // whether the plane flies that way (predict.js)
      },
      level: level(a, p.fix), altFt: typeof a.alt_baro === 'number' ? a.alt_baro : Math.round(p.fix.alt / FT),
      gs: a.gs, track: p.fix.known ? p.fix.track : null, vs: a.baro_rate ?? a.geom_rate ?? 0,
      vsKnown: (a.baro_rate ?? a.geom_rate) != null, manufacturer: m?.manufacturer ?? null,
      now: { dist: Math.round(h.dist), bearing: r1(h.bearing), elevation: r1(h.elevation), hidden: hiddenBy(horizon, blocked, p.az, p.el, p.hd) },
      approaching: c ? c.t > 0 : null,
      closest: c && c.t > 0 && c.t < PASS_HORIZON_S
        ? { t: Math.floor(c.t), dist: Math.round(c.dist), bearing: r1(c.bearing), elevation: r1(c.elevation) } : null,
    };
  }

  return {
    planes, home, live, update, prune, look, ahead, snapshot,
    get ground() { return ground; },
    get horizon() { return horizon; },
    get horizonVersion() { return horizonVersion; },
    // h: horizon.js, g: the ground's ellipsoidal height, once they are known.
    setHorizon(h, g) { horizon = h; horizonVersion++; setGround(g); },
    // details: GET /api/flight/:hex, which can fill in a name.
    setMeta(p, details) { p.meta = details; nameOf(p); },
    toEnu: (lat, lon, alt, out) => obs.toEnu(lat, lon, alt, out),
  };
}
