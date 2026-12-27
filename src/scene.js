import { closestApproach, routeProgress, visible } from '../core/predict.js';
import { viewingWindow, keepPass } from '../core/windows.js';
import { store, actions, setSetting } from './store.js';
import { attachLookControls } from './look-controls.js';
import { NO_GEOID } from '../core/geoid.js';
import { loadGeoid } from './geoid-load.js';
import { angularSpeed, renderInterval } from '../core/cadence.js';
import { placeLabel, strongSet, wantsDot, wantsLabel, DOT_M, FADE_M, FAR_M } from '../core/labels.js';
import { addFix, createTrail } from '../core/trail.js';
import { edgePointer, framePitch, homeHorizonRow, offDefault, pitchForHorizon } from '../core/view.js';
import { askCompass, watchCompass } from './orientation.js';
import { aircraftName, countdown, norm } from '../core/words.js';
import { skyNow } from './clock.js';
import { sunlitAbove, sunPosition } from '../core/sun.js';
import { phaseOf } from '../core/theme.js';
import { initial as ambientInitial, input as ambientInput, tick as ambientTick, TURN_MS } from './ambient.js';
import { azOf, createCamera, dirOf, elOf, onScreen, project, pxPerDeg, unproject } from '../core/projection.js';
import { createFrame } from '../core/geo.js';
import { flatHorizon, hiddenBy, refractionLift, skylineAt } from '../core/horizon.js';
import { loadHorizon } from './horizon-load.js';
import { limitingMagnitude, moonPosition, parseStars, refract, starMatrix } from '../core/astro.js';
import { mix, prepare, skyColor, skyTexture, css } from '../core/sky-color.js';
import { createSkyGL } from './sky-gl.js';
import * as draw from './sky-draw.js';

const STARS_URL = new URL('../core/assets/stars.bin', import.meta.url);

// The sky from where you stand, drawn: the sky's colours and stars on the GPU (sky-gl.js), the
// hills, moon and compass on a 2D canvas redrawn only when the view moves, and the planes on a
// third canvas redrawn as often as they need. Pushes snapshots to the React overlay through
// store.js and fills `actions`. The map (map-view.js) is loaded the first time it is opened.
// The component can remount (StrictMode, Fast Refresh): all resources belong to one mount.
// config: GET /api/config, see server/config.js.
export async function startScene({ config, signal, watchAircraft, readFlight, isActive }) {
  signal.throwIfAborted();
  const disposers = [];
  const timers = new Set();
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const id of timers) { clearTimeout(id); clearInterval(id); }
    cancelAnimationFrame(raf);
    for (const fn of disposers.reverse()) fn();
    signal.removeEventListener('abort', dispose);
  }
  signal.addEventListener('abort', dispose, { once: true });
  const listen = (target, event, callback, options) => {
    target.addEventListener(event, callback, options);
    disposers.push(() => target.removeEventListener(event, callback, options));
  };
  const later = (fn, ms) => {
    if (disposed) return;
    const id = setTimeout(() => { timers.delete(id); if (!disposed) fn(); }, ms);
    timers.add(id);
    return id;
  };
  const every = (fn, ms) => {
    const id = setInterval(() => { if (!disposed && isActive()) fn(); }, ms);
    timers.add(id);
    return id;
  };
  let raf = 0;

  try {
    // Labels are drawn on canvas: the font must be there first (self-hosted, quick).
    await Promise.race([Promise.all([document.fonts?.load('600 14px "Inter Variable"'), document.fonts?.load('500 12px "Inter Variable"')]), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
    const STALE_MS = 60000; // drop a plane whose last position is older than this
    const PASS_KM = 8;
    const PASS_HORIZON_S = 20 * 60;
    const APPROX_S = 5 * 60; // passes further out than this (by their best moment) are shown as approximate
    const TURN_DEG_S = 0.5; // a faster track change is a turn: its straight-line prediction won't hold
    const MAX_PASSES = 12; // the next card, its list and Tonight show no more

    const KT = 0.514444, FT = 0.3048, FPM = 0.00508;
    const R = 6371000, RAD = Math.PI / 180;
    const phone = matchMedia('(pointer: coarse)').matches;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let settings = store.get().settings;
    const { radiusNm: RADIUS_NM, blocked: BLOCKED, airports: AIRPORTS } = config;
    const EYE = config.location.eyeHeightM ?? 1.7;
    const geoid = await loadGeoid().catch((e) => (console.warn('geoid unavailable, heights off by up to 100 m', e), NO_GEOID));
    signal.throwIfAborted();

    // Home, and the observer's frame: east, north, up from the eye, ellipsoidal heights like
    // ADS-B alt_geom. The ground height comes with the horizon (elevation tiles); until then,
    // location.alt (or sea level).
    const HOME = { lat: config.location.lat, lon: config.location.lon, alt: 0 };
    let ground = (config.location.alt ?? 0) + geoid.undulation(HOME.lat, HOME.lon);
    let obs, horizon = flatHorizon(EYE), horizonVersion = 0;
    function setGround(g) {
      ground = g;
      HOME.alt = g + EYE;
      obs = createFrame(HOME.lat, HOME.lon, HOME.alt);
      for (const p of planes.values()) { p.ms = undefined; for (const t of p.trail.points) obs.toEnu(t.lat, t.lon, t.alt, t.v); }
    }
    const planes = new Map();
    // bench/run.js: frame times and when the first plane is drawn.
    const bench = globalThis.__planeGazingBench?.({ planes, horizon: () => horizon, camera: () => camera(), view: () => view, actions, store });
    setGround(ground);
    store.set({ horizon: config.elevation ? 'loading' : 'none' });
    loadHorizon(config, geoid, { signal }).then((h) => {
      if (disposed) return;
      horizon = h.horizon;
      horizonVersion++;
      setGround(h.ground);
      store.set({ horizon: h.state });
      bench?.horizon?.(h.state);
      redraw();
    }).catch(() => {});

    // --- canvases ---------------------------------------------------------------------------
    const root = document.getElementById('view');
    const glCanvas = root.querySelector('#sky-gl'), hillCanvas = root.querySelector('#sky-hills'), canvas = root.querySelector('#sky');
    const gl = createSkyGL(glCanvas);
    disposers.push(() => gl?.dispose());
    const hctx = hillCanvas.getContext('2d'), ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1, glDpr = 1;
    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const d = Math.min(devicePixelRatio || 1, settings.lowPower ? 1 : 2);
      if (w === W && h === H && d === dpr) return false;
      W = w; H = h; dpr = d; glDpr = Math.min(d, phone || settings.lowPower ? 1 : 1.5);
      for (const [c, k] of [[canvas, dpr], [hillCanvas, dpr], [glCanvas, glDpr]]) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
      lastGlKey = lastHillKey = '';
      return true;
    }
    const resized = new ResizeObserver(() => { if (resize()) redraw(); });
    resized.observe(canvas);
    disposers.push(() => resized.disconnect());
    fetch(STARS_URL).then((r) => r.arrayBuffer()).then((b) => { if (!disposed && gl) { gl.setStars(parseStars(new Uint8Array(b))); lastGlKey = ''; redraw(); } })
      .catch((e) => console.warn('stars unavailable', e));

    // --- the sky: sun, moon, colours, stars, from the clock (?at= previews too) ----------------
    let sky, sunAlt, sunDir, moon, skyBytes, skyMinute = -1, stars, lim = 0, skyVersion = 0, night = false, phase = 'night';
    function updateSky(force) {
      const t = skyNow(), minute = Math.floor(t / 60000);
      if (!force && minute === skyMinute) return false;
      skyMinute = minute;
      const s = sunPosition(t, HOME.lat, HOME.lon), m = moonPosition(t, HOME.lat, HOME.lon);
      sunAlt = s.altitude;
      moon = { ...m, apparent: [m.azimuth, refract(m.altitude)] };
      sky = prepare({ sun: { alt: s.altitude, az: s.azimuth }, moon: { alt: m.altitude, az: m.azimuth, lit: m.lit } });
      sunDir = dirOf(s.azimuth, refract(s.altitude));
      skyBytes = skyTexture(sky, skyBytes);
      gl?.setSky(skyBytes);
      stars = starMatrix(t, HOME.lat, HOME.lon);
      lim = limitingMagnitude(s.altitude);
      phase = phaseOf(sunAlt);
      if (night !== sunAlt < -6) night = !night;
      skyVersion++;
      return true;
    }
    updateSky(true);
    const sunColor = () => { const k = Math.min(1, Math.max(0, (sunAlt + 1) / 12)); return mix([1, 0.62, 0.36], [1, 0.97, 0.9], k); };

    // --- the view: where you look ---------------------------------------------------------
    // You stand and look around: drag turns your head (grab the sky), scroll or pinch zooms the
    // field of view like binoculars, the phone's compass can aim it. `view` is degrees: heading
    // (from north), pitch (up), fov (across the width of the screen).
    // The default pitch is worked out from the layout (view.js homeHorizonRow): the horizon low,
    // the sky the subject. Until the canvas has a size, a pitch that is about right.
    const DEFAULT_FOV = phone ? 76 : 96, MIN_FOV = 3, MAX_FOV = phone ? 110 : 130;
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    const wrap = (d) => ((d % 360) + 540) % 360 - 180;
    // Start facing the light: the sun's side of the sky in the day and the twilight, the moon at
    // night when it is up, else the south (north in the southern hemisphere).
    const sun0 = sunPosition(skyNow(), HOME.lat, HOME.lon);
    const view = {
      heading: sun0.altitude > -12 ? norm(sun0.azimuth - 25) : moon.altitude > 5 ? norm(moon.azimuth - 15) : HOME.lat >= 0 ? 180 : 0,
      pitch: phone ? 31 : 22, fov: DEFAULT_FOV,
    };
    let homeKey = '', homeValue = view.pitch, homeApplied = view.pitch;
    function homePitch() {
      const { top = 0, bottom = 0, rest = bottom } = store.get().insets, disc = store.get().discRect;
      const key = `${W}x${H} ${top} ${rest} ${disc?.y}`;
      if (key !== homeKey && W && H) {
        homeKey = key;
        const row = homeHorizonRow({ height: H, top, rest, disc, phone });
        homeValue = Math.round(pitchForHorizon({ fov: DEFAULT_FOV, width: W, height: H, top, bottom: rest }, row) * 100) / 100;
      }
      return homeValue;
    }
    // While nobody has moved the view's pitch away from the default, it follows the layout (the
    // first size, the radar disc appearing, a resized window).
    function keepHome() {
      if (anim || view.pitch !== homeApplied || view.fov !== DEFAULT_FOV) return;
      view.pitch = homeApplied = homePitch();
    }
    let mode = 'home';
    let anim = null; // { from, to, t0, ms, done }
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    function flyTo(to, ms, done) {
      const target = { heading: to.heading ?? view.heading, pitch: clamp(to.pitch ?? view.pitch, -20, 90), fov: to.fov ?? view.fov };
      if (still.matches || !ms) { Object.assign(view, target); anim = null; done?.(); redraw(); return; }
      anim = { from: { ...view }, to: target, t0: performance.now(), ms, done };
      redraw();
    }
    function stepAnim(now) {
      if (!anim) return;
      const t = Math.min(1, (now - anim.t0) / anim.ms), k = ease(t), { from, to } = anim;
      view.heading = norm(from.heading + wrap(to.heading - from.heading) * k);
      view.pitch = from.pitch + (to.pitch - from.pitch) * k;
      view.fov = from.fov + (to.fov - from.fov) * k;
      if (t >= 1) { Object.assign(view, to); const done = anim.done; anim = null; done?.(); }
    }
    const camera = () => {
      const { top = 0, bottom = 0 } = store.get().insets;
      return createCamera({ ...view, width: W, height: H, top, bottom });
    };
    // Following a plane, the ambient watch, the phone compass: each frame, aim the view.
    let watching, followSeq = 0, ambientHex = null;

    function stopFollowing() {
      if (!store.get().followingHex) return;
      followSeq++;
      watching = undefined;
      anim = null;
      store.set({ followingHex: null });
    }

    const look = attachLookControls(canvas, {
      isHome: () => true,
      takeOver() {
        stopFollowing();
        anim = null;
        if (mode === 'home' && settings.orient) setOrientation(false); // or the compass snaps back
        if (mode === 'overview') mapView?.takeOver();
      },
      rotate(dx, dy) {
        if (mode === 'overview') return mapView?.pan(dx, dy);
        const k = view.fov / Math.max(W, H);
        view.heading = norm(view.heading - dx * k);
        view.pitch = clamp(view.pitch + dy * k, -20, 90);
        redraw();
      },
      zoom,
      tap: (x, y) => (mode === 'overview' ? mapView?.tap(x, y) : tapSky(x, y)),
    });
    disposers.push(() => look.dispose());

    // Keyboard: arrows look around, + and - zoom. Not while typing or inside a panel.
    const TURN_KEYS = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] };
    listen(window, 'keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select, [role=dialog]')) return;
      const turn = TURN_KEYS[e.key];
      if (turn && mode === 'home') {
        e.preventDefault();
        stopFollowing();
        anim = null;
        view.heading = norm(view.heading + turn[0]);
        view.pitch = clamp(view.pitch + turn[1], -20, 90);
        redraw();
      } else if (e.key === '+' || e.key === '=') zoom(0.8);
      else if (e.key === '-') zoom(1.25);
    });

    function zoom(factor, at) { // > 1 zooms out
      if (mode === 'overview') return mapView?.zoom(1 / factor, at);
      anim = null;
      view.fov = clamp(view.fov * factor, MIN_FOV, MAX_FOV);
      redraw();
    }
    listen(canvas, 'wheel', (e) => {
      e.preventDefault();
      zoom(1 + clamp(e.deltaY, -100, 100) * 0.0015, { x: e.offsetX, y: e.offsetY });
    }, { passive: false });

    // Back to the default view: level, unzoomed, still facing the same way.
    function recentre() {
      stopFollowing();
      if (mode !== 'home') return mapView?.recentre();
      const pitch = homePitch();
      flyTo({ pitch, fov: DEFAULT_FOV }, 1000, () => { homeApplied = pitch; });
    }

    // Phone compass (home mode): the view follows where the back of the phone points
    // (orientation.js). It starts turning once the phone points ORIENT_START away and settles
    // within ORIENT_STOP, so a phone lying still doesn't keep drawing frames for sensor noise.
    const ORIENT_START = 0.3, ORIENT_STOP = 0.02;
    let orientation, orientSettling = false, unwatchCompass = null;
    const orientTarget = () => ({ heading: norm(orientation.heading + settings.headingOffset), pitch: clamp(orientation.pitch, -20, 90) });
    function onOrient(o) {
      orientation = o;
      if (orientSettling || mode !== 'home' || watching) return;
      const t = orientTarget();
      if (Math.abs(wrap(t.heading - view.heading)) > ORIENT_START || Math.abs(t.pitch - view.pitch) > ORIENT_START) {
        orientSettling = true;
        redraw();
      }
    }
    async function setOrientation(on) {
      unwatchCompass?.();
      unwatchCompass = null;
      orientation = undefined;
      if (on) on = await askCompass(); // iOS asks the user; without HTTPS there is no compass
      if (disposed) return false;
      if (on) unwatchCompass = watchCompass(onOrient);
      setSetting('orient', on);
      return on;
    }
    disposers.push(() => unwatchCompass?.());
    if (settings.orient) setOrientation(true);
    function stepOrientation() {
      if (mode !== 'home' || !orientation || watching || look.isInteracting()) { orientSettling = false; return; }
      if (!orientSettling) return;
      const t = orientTarget(), dh = wrap(t.heading - view.heading), dp = t.pitch - view.pitch;
      if (Math.abs(dh) < ORIENT_STOP && Math.abs(dp) < ORIENT_STOP) { orientSettling = false; return; }
      view.heading = norm(view.heading + dh * 0.2); // smoothed: raw compass readings jitter
      view.pitch += dp * 0.2;
    }

    // Where a plane is (or will be in ms), as heading and pitch to aim the view at: framed so a low
    // plane does not pull the horizon up the screen (view.js framePitch).
    function aimAt(p, ahead = 0) {
      const f = reckon(p.fix, Date.now() + ahead), v = obs.toEnu(f.lat, f.lon, f.alt);
      return { heading: azOf(v[0], v[1]), pitch: framePitch(elOf(...v) + refractionLift(Math.hypot(v[0], v[1])), homePitch(), camera()) };
    }
    // Follow is separate from selecting, so you can read several flight cards without the view moving.
    function follow(p) {
      const seq = ++followSeq;
      watching = undefined;
      store.set({ followingHex: p.hex });
      if (mode === 'overview') { mapView?.follow(p.hex); return; }
      flyTo(aimAt(p, 1200), 1200, () => { if (seq === followSeq && planes.get(p.hex) === p) watching = p; });
    }
    // Turn to a plane once, without following it: an edge pointer or a list row was tapped.
    function lookAt(p) {
      stopFollowing();
      if (mode === 'overview') { mapView?.lookAt(p.hex); return; }
      flyTo(aimAt(p, 1500), 1500);
    }
    // Ambient (ambient.js): left alone, turn slowly to the next pass and track it.
    let amb = ambientInitial(Date.now());
    function ambientEffect(effect) {
      if (!effect) return;
      if (effect === 'release') {
        if (!ambientHex) anim = null;
        ambientHex = null;
        store.set({ ambient: null });
      } else if (effect.turnTo) {
        const p = planes.get(effect.turnTo);
        if (!p?.fix) return;
        flyTo({ ...aimAt(p, TURN_MS), fov: DEFAULT_FOV }, TURN_MS);
        ambientHex = null;
        store.set({ ambient: { hex: p.hex, name: p.name } });
      } else if (effect.track) ambientHex = effect.track;
    }
    const ambientTouched = () => { const r = ambientInput(amb, Date.now()); amb = r.state; ambientEffect(r.effect); };
    for (const type of ['pointerdown', 'wheel', 'keydown', 'touchstart']) listen(window, type, ambientTouched, { capture: true, passive: true });
    function stepTracking() {
      const p = mode === 'home' && !anim && (watching ?? (ambientHex && planes.get(ambientHex)));
      if (!p?.enu) return false;
      view.heading = p.az; view.pitch = clamp(framePitch(p.el, homePitch(), camera()), -20, 90);
      return true;
    }

    // --- aircraft ---------------------------------------------------------------------------
    // hex -> { hex, fix, ac, now, enu, az, el, dist, hd, trail, name, dest, strong, dot, ... }
    let nextHex; // the next pass over home, from the last emit()

    function advance(f, dt, result = {}) {
      const d = f.gs * dt, tr = f.track * RAD;
      result.lat = f.lat + (d * Math.cos(tr) / R) / RAD;
      result.lon = f.lon + (d * Math.sin(tr) / (R * Math.cos(f.lat * RAD))) / RAD;
      result.alt = f.alt + f.vs * dt;
      result.gs = f.gs; result.track = f.track; result.vs = f.vs; result.t = f.t; result.known = f.known;
      return result;
    }
    const reckon = (f, now = Date.now(), result) => advance(f, Math.min((now - f.t) / 1000, 60), result);

    // a.pos_at: when the position was measured (epoch ms, stamped by server/aircraft.js).
    // Missing speed or track: the plane is drawn where it is but not moved or predicted (known: false).
    function toFix(a) {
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

    // New fixes don't snap: the gap between the old prediction and the new fix fades out over
    // BLEND_MS. Big gaps (stale data, bad fix) snap anyway.
    const BLEND_MS = 2000;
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

    function addPlane(hex) {
      const p = { hex, trail: createTrail(), strong: false, dot: false, rot: 0, vel: [0, 0, 0] };
      planes.set(hex, p);
      return p;
    }
    function removePlane(hex) {
      if (selectedHex === hex) select(undefined); // also stops following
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

    function updatePlane(p, a, fix) {
      p.ac = a;
      nameOf(p);
      if (p.fix && fix.t <= p.fix.t) return; // same position as last poll: no new trail point
      const now = Date.now();
      if (p.fix) {
        const was = reckon(p.fix, now), is = reckon(fix, now);
        const corr = { lat: was.lat - is.lat, lon: was.lon - is.lon, alt: was.alt - is.alt, t0: now };
        p.corr = Math.abs(corr.lat) + Math.abs(corr.lon) < 0.05 ? corr : undefined; // ~5 km
        const dt = (fix.t - p.fix.t) / 1000;
        p.turn = p.fix.known && fix.known ? Math.abs(((fix.track - p.fix.track + 540) % 360) - 180) / dt : 0; // deg/s
      }
      p.fix = fix;
      p.vel[0] = fix.gs * Math.sin(fix.track * RAD); p.vel[1] = fix.gs * Math.cos(fix.track * RAD); p.vel[2] = fix.vs;
      const v = obs.toEnu(fix.lat, fix.lon, fix.alt);
      addFix(p.trail, fix, { x: v[0], y: v[1], z: v[2], v, lat: fix.lat, lon: fix.lon, alt: fix.alt });
      p.ms = undefined;
      live(p, now);
    }

    // --- drawing the sky ----------------------------------------------------------------------
    let lastGlKey = '', lastHillKey = '', compassShift = 0, pxPerS = 0, hits = [];
    let strobeUntil = 0, strobePeriod = -1, firstDrawn = false;
    const AHEAD_N = 14;
    let aheadUntil = 0; // epoch ms of the selected plane's closest approach, 0: none
    // The selection ring appears shrinking from twice the size as it fades in.
    let markerHex, markerFrom = 0, markerLeaving = false, busyUntil = 0;
    function showMarker(hex) {
      if (hex ? hex === markerHex && !markerLeaving : markerLeaving || !markerHex) return;
      markerFrom = performance.now();
      markerLeaving = !hex;
      if (hex) markerHex = hex;
      busyUntil = markerFrom + (still.matches ? 0 : hex ? 800 : 200);
      redraw();
    }
    const easeOut = (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k));

    // The static layer: hills, blocked sectors, the moon, airports on the horizon, the compass.
    function drawStatic(cam, key) {
      if (key === lastHillKey) return;
      lastHillKey = key;
      hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hctx.clearRect(0, 0, W, H);
      if (!gl) { // no WebGL: a plain gradient of the same model, straight up from the horizon
        const g = hctx.createLinearGradient(0, H, 0, 0), c = [0, 0, 0];
        for (let i = 0; i <= 10; i++) {
          const d = unproject(cam, W / 2, H - (H * i) / 10);
          g.addColorStop(i / 10, css(skyColor(sky, azOf(d[0], d[1]), elOf(...d), c)));
        }
        hctx.fillStyle = g; hctx.fillRect(0, 0, W, H);
      }
      const dark = Math.min(1, Math.max(0, (-sunAlt - 2) / 10));
      if (moon.apparent[1] > -1) draw.drawMoon(hctx, cam, moon, sunDir, dark);
      draw.drawHills(hctx, cam, horizon, sky, phase);
      draw.drawBlocked(hctx, cam, BLOCKED, sky);
      const names = []; for (const ap of airportMarks()) draw.drawAirportMark(hctx, cam, ap, names);
      const { top = 0, bottom = 0 } = store.get().insets;
      compassShift = draw.drawCompass(hctx, cam, { lo: top + 40, hi: H - bottom - 8, avoid: [store.get().discRect].filter(Boolean) });
    }
    // Airports within 60 km, on the hills at their bearing: small, quiet context.
    let apMarks = null, apKey = '';
    function airportMarks() {
      const list = feed?.airports?.length ? feed.airports : AIRPORTS, key = `${list.map((a) => a.icao).join()}|${horizonVersion}`;
      if (key === apKey) return apMarks;
      apKey = key;
      apMarks = list.flatMap((ap) => {
        const r = ap.runways?.[0];
        if (!r) return [];
        const lat = ap.runways.reduce((s, x) => s + x.lat, 0) / ap.runways.length, lon = ap.runways.reduce((s, x) => s + x.lon, 0) / ap.runways.length;
        const v = obs.toEnu(lat, lon, ground), hd = Math.hypot(v[0], v[1]);
        if (hd > 60000 || hd < 1500) return [];
        const az = azOf(v[0], v[1]);
        return [{ az, el: Math.max(skylineAt(horizon, az, hd), elOf(...v)) + 0.2, name: ap.name, hd }];
      }).sort((a, b) => a.hd - b.hd); // the nearest keeps its name where two would collide
      return apMarks;
    }

    function drawSky(now) {
      const cam = camera(), ms = Date.now();
      const camKey = `${W}x${H}@${dpr} ${view.heading.toFixed(3)} ${view.pitch.toFixed(3)} ${view.fov.toFixed(3)} ${cam.top} ${cam.bottom}`;
      const glKey = `${camKey} ${skyVersion}`;
      if (gl && glKey !== lastGlKey) {
        lastGlKey = glKey;
        gl.draw(cam, glDpr, { sun: sunDir, sunR: 0.27 * RAD, sunColor: sunColor(), sunOn: sunDir[2] > -0.03 ? 1 : 0, starMatrix: stars, lim, starAlpha: lim > 0 ? 1 : 0 });
      }
      drawStatic(cam, `${glKey} ${horizonVersion} ${apKey} ${JSON.stringify(store.get().discRect)}`);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const sel = planes.get(selectedHex);
      if (sel?.az != null) draw.drawBearingMark(ctx, cam, sel.az, compassShift);
      const ppd = pxPerDeg(cam), zoomK = clamp(Math.sqrt(DEFAULT_FOV / view.fov), 0.85, 2.2);
      const strobe = night && !still.matches && now < strobeUntil;
      const contrail = contrailLook();
      const pr = {}, shown = [];
      let fastest = 0;
      for (const p of planes.values()) {
        live(p, ms);
        project(cam, ...p.enu, pr);
        p.on = onScreen(cam, pr, 40);
        if (!p.on) continue;
        p.sx = pr.x; p.sy = pr.y;
        p.hidden = hiddenBy(horizon, BLOCKED, p.az, p.el, p.hd);
        p.size = clamp(560 / (p.dist / 1000 + 6), 10, 46) * zoomK;
        // Nose: towards where it will be in 30 s, projected, so it matches its travel on screen.
        if (p.fix.known) {
          const q = project(cam, p.enu[0] + p.vel[0] * 30, p.enu[1] + p.vel[1] * 30, p.enu[2] + p.vel[2] * 30, {});
          if (q.ok && Math.hypot(q.x - pr.x, q.y - pr.y) > 0.5) p.rot = Math.atan2(q.x - pr.x, -(q.y - pr.y));
        }
        fastest = Math.max(fastest, angularSpeed(p.enu[0], p.enu[1], p.enu[2], p.vel[0], p.vel[1], p.vel[2]) / RAD * ppd);
        shown.push(p);
      }
      pxPerS = fastest;
      shown.sort((a, b) => b.dist - a.dist);
      // Contrails, then the planes on them, far ones first.
      for (const p of shown) if (!p.dot || p.strong) drawTrail(cam, p, ms, contrail);
      hits = [];
      // Far planes: a small cross along the track (dark against bright sky, pale at dusk), a stub
      // of contrail when cruising high by day, their lights after dark (sky-draw.js drawFar).
      const tone = phase === 'day' || phase === 'golden' ? 'dark' : phase === 'dusk' ? 'pale' : null;
      const stubImage = contrail.k >= 0.6 ? draw.contrailStub(contrail.color, phase === 'golden' ? 0.7 : 0.6) : null;
      const farK = clamp(zoomK, 0.9, 1.8);
      for (const p of shown) {
        const selected = p.hex === selectedHex, dot = p.dot && !p.strong;
        if (dot) {
          // Further still, a little smaller and fainter: depth, and a quieter band along the horizon.
          const high = p.now.alt - ground > 7500, far = clamp((p.dist - DOT_M) / 70000, 0, 1);
          draw.drawFar(ctx, {
            x: p.sx, y: p.sy, rot: p.rot, k: farK * (1 - 0.2 * far), tone, lights: night, beacon: strobe, hidden: !!p.hidden,
            alpha: (p.hidden ? 0.3 : 1) * (1 - 0.45 * far),
            stub: high && stubImage && !p.hidden ? 15 * farK : 0, stubImage,
          });
        } else {
          const landing = night && p.now.alt - ground < 2500 && p.fix.vs < -1.5;
          draw.drawPlane(ctx, {
            x: p.sx, y: p.sy, size: p.size, rot: p.rot, color: selected ? draw.AMBER : draw.INK, night, landing,
            strobe, hidden: !!p.hidden, alpha: p.hidden ? 0.5 : 1,
          });
        }
        hits.push({ hex: p.hex, x: p.sx, y: p.sy, r: Math.max(phone ? 26 : 16, p.size * 0.7) });
      }
      if (shown.length && !firstDrawn) { firstDrawn = true; bench?.aircraft?.(); }
      // The selected plane: ring, way ahead, and labels (strong first, so they win the space).
      if (markerHex) {
        const p = planes.get(markerHex), t = still.matches ? 1e4 : now - markerFrom;
        if (!p?.on || (markerLeaving && t >= 200)) { if (!p || markerLeaving) markerHex = undefined; } else {
          const alpha = markerLeaving ? 1 - (t / 200) ** 2 : 1 - (1 - Math.min(t / 200, 1)) ** 2;
          const k = markerLeaving ? 1 + 0.5 * easeOut(t / 800) : 2 - easeOut(t / 800);
          draw.drawRing(ctx, p.sx, p.sy, (p.size * 0.62 + 8) * k, Math.max(0, alpha));
        }
      }
      const ahead = aheadUntil && sel?.on !== undefined ? drawAheadPath(cam, sel, ms) : null;
      drawLabels(cam, shown, ahead);
    }

    // Contrails are white by day, warm in the golden hour, faint at night (there they are rarely seen).
    function contrailLook() {
      const warm = phase === 'golden' ? 0.5 : phase === 'dusk' ? 0.3 : 0;
      const c = mix([1, 1, 1], sky.pal.glow, warm).map((v) => Math.round(v * 255)).join(', ');
      return { color: c, k: phase === 'night' ? 0.3 : phase === 'dusk' ? 0.6 : 1 };
    }
    // Through the plane's past positions, cut at a window that is longer for high cruising traffic.
    const trailPts = [];
    function drawTrail(cam, p, ms, look) {
      const altAgl = p.now.alt - ground, high = altAgl > 7500, mid = altAgl > 3000;
      const windowMs = (high ? 100 : mid ? 50 : 25) * 1000;
      const { points, times } = p.trail;
      trailPts.length = 0;
      trailPts.push({ x: p.sx, y: p.sy });
      let prev = p.enu;
      for (let i = points.length - 1; i >= 0; i--) {
        let v = points[i].v;
        const age = ms - times[i];
        if (age > windowMs) {
          if (i + 1 >= points.length && ms - times[i] > windowMs) { // only one old point: cut along the line to the plane
            const k = (ms - windowMs - times[i]) / Math.max(1, ms - times[i]);
            v = [v[0] + (prev[0] - v[0]) * k, v[1] + (prev[1] - v[1]) * k, v[2] + (prev[2] - v[2]) * k];
          } else {
            const t1 = times[i + 1], k = (t1 - (ms - windowMs)) / Math.max(1, t1 - times[i]);
            v = [prev[0] + (v[0] - prev[0]) * k, prev[1] + (v[1] - prev[1]) * k, prev[2] + (v[2] - prev[2]) * k];
          }
        }
        const q = project(cam, ...v, {});
        if (!q.ok) break;
        trailPts.push(q);
        if (age > windowMs) break;
        prev = points[i].v;
      }
      const width = clamp(p.size * (high ? 0.09 : 0.06), 1, high ? 3.2 : 2);
      const alpha = (high ? 0.55 : mid ? 0.32 : 0.18) * look.k * (p.hidden ? 0.4 : 1) * (p.hex === selectedHex ? 1.3 : 1);
      draw.drawContrail(ctx, trailPts, { width, alpha: Math.min(0.8, alpha), color: look.color });
    }

    function drawAheadPath(cam, p, ms) {
      const left = (aheadUntil - ms) / 1000;
      if (!p?.now || left <= 0) return;
      const pts = [], f = {}, v = [0, 0, 0];
      for (let i = 0; i < AHEAD_N; i++) {
        advance(p.now, (left * i) / (AHEAD_N - 1), f);
        const q = project(cam, ...obs.toEnu(f.lat, f.lon, f.alt, v), {});
        if (q.ok) pts.push(q);
      }
      if (pts.length < 2) return null;
      draw.drawAhead(ctx, pts);
      const end = pts.at(-1);
      return { x: end.x, y: end.y, text: left < 30 ? 'closest now' : `closest in ${countdown(left)}` };
    }

    // Strong planes (the next passes, the selected one) always; on desktop also near ones, fading
    // with distance. Each label goes on a free side of its plane (labels.js placeLabel): clear of
    // the overlay's cards and buttons and of the labels already placed, the selected plane's first.
    // With no free side it is left out.
    function drawLabels(cam, shown, ahead) {
      const cover = store.get().occupied, blockers = [...cover];
      const underCover = (x, y) => cover.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      const bounds = { x0: 4, y0: cam.top + 4, x1: W - 4, y1: H - cam.bottom - 4 };
      if (ahead) {
        const lines = [ahead.text], size = draw.labelSize(ctx, lines, false);
        const box = placeLabel({ x: ahead.x, y: ahead.y, r: 10 }, size, blockers, bounds, aheadSide);
        aheadSide = box?.side;
        if (box) { draw.drawLabel(ctx, box.x + box.w / 2, box.y, lines, { strong: false, accent: true }); blockers.push(box); }
      }
      const order = shown.filter((p) => p.strong || wantsLabel({ strong: false, phone, distance: p.dist, had: p.labelled }))
        .sort((a, b) => ((b.hex === selectedHex) - (a.hex === selectedHex)) || (b.strong - a.strong) || a.dist - b.dist);
      for (const p of order) {
        const strong = p.strong;
        const alpha = strong ? 1 : clamp((FAR_M - p.dist) / (FAR_M - FADE_M), 0, 1);
        if (alpha < 0.05 || underCover(p.sx, p.sy)) { p.labelled = false; continue; } // a plane under a card keeps its label there too
        const hiddenWords = p.hidden === 'hill' ? 'behind the hills' : p.hidden === 'blocked' ? 'out of sight from here' : null;
        const lines = strong ? [p.name, hiddenWords ?? (p.dest ? `to ${p.dest}` : null)].filter(Boolean) : [p.name];
        const r = p.hex === markerHex ? p.size * 0.62 + 10 : p.dot && !strong ? 4 : p.size * 0.5 + 2; // clear of the selection ring
        const box = placeLabel({ x: p.sx, y: p.sy, r }, draw.labelSize(ctx, lines, strong), blockers, bounds, p.labelSide);
        if (!box) { p.labelled = false; continue; }
        p.labelSide = box.side;
        const drawn = draw.drawLabel(ctx, box.x + box.w / 2, box.y, lines, { strong, alpha: alpha * (p.hidden && !strong ? 0.6 : 1), accent: p.hex === selectedHex });
        blockers.push(drawn);
        p.labelled = true;
        hits.push({ hex: p.hex, box: drawn });
      }
    }
    let aheadSide;

    // Tap: the nearest plane within reach (generous on a phone), labels count too. Anywhere else
    // lets go of the selection.
    function tapSky(x, y) {
      let best = null, bestD = Infinity;
      for (const h of hits) {
        if (h.box) {
          if (x >= h.box.x && x <= h.box.x + h.box.w && y >= h.box.y && y <= h.box.y + h.box.h) { best = h.hex; break; }
          continue;
        }
        const d = Math.hypot(x - h.x, y - h.y);
        if (d <= h.r && d < bestD) { best = h.hex; bestD = d; }
      }
      select(best ?? undefined);
    }

    // --- the frame loop: on demand -------------------------------------------------------------
    // A frame is drawn when something visible changed (input, new positions, the selection) and
    // otherwise at the pace the fastest plane on screen needs (cadence.js): nothing runs freely.
    let covered = false, lastFrame = 0;
    function redraw() { if (!raf && !disposed) raf = requestAnimationFrame(frame); }
    function frame(now) {
      raf = 0;
      clearTimeout(frameTimer); frameTimer = 0;
      if (!isActive()) return; // visibilitychange asks again
      // Phones and low power: 30 fps at most.
      if ((phone || settings.lowPower) && now - lastFrame < 30) { redraw(); return; }
      lastFrame = now;
      const t0 = performance.now();
      if (updateSky()) lastHillKey = '';
      keepHome();
      stepAnim(now);
      stepOrientation();
      const tracking = stepTracking();
      const busy = !!anim || orientSettling || tracking || now < busyUntil || look.isInteracting();
      if (mode === 'home') {
        if (night && !still.matches) {
          const period = Math.floor(Date.now() / STROBE_MS);
          if (period !== strobePeriod) { strobePeriod = period; strobeUntil = now + 90; }
        }
        drawSky(now);
        emitView();
      } else mapView?.draw(now);
      bench?.frame?.(performance.now() - t0, mode);
      if (covered && !busy) return;
      const mapBusy = mode === 'overview' && mapView?.busy();
      let iv = busy || mapBusy ? 0 : renderInterval({ covered, busy: false, pxPerS: mode === 'home' ? pxPerS : mapView?.pxPerS() ?? 0 });
      if (mode === 'home' && night && !still.matches) {
        const toStrobe = now < strobeUntil ? strobeUntil - now : STROBE_MS - (Date.now() % STROBE_MS);
        iv = Math.min(iv, toStrobe / 1000);
      }
      if (iv === 0) redraw();
      else if (iv < Infinity) frameTimer = setTimeout(redraw, iv * 1000);
    }
    const STROBE_MS = 1500;
    let frameTimer = 0;
    disposers.push(() => clearTimeout(frameTimer));
    listen(document, 'visibilitychange', () => { if (!document.hidden) redraw(); });

    let feed; // last snapshot from the server (/api/stream, or /api/aircraft when polling)
    // Settings and overlay state that change what is drawn.
    disposers.push(store.subscribe(() => {
      const s = store.get();
      const lowChanged = s.settings.lowPower !== settings.lowPower;
      settings = s.settings;
      if (lowChanged) { W = 0; resize(); }
      if (covered !== s.covered) { covered = s.covered; if (!covered) redraw(); }
      if (s.occupied !== lastOccupied) { lastOccupied = s.occupied; redraw(); }
      if (s.insets !== lastInsets || s.discRect !== lastDisc) {
        const grew = lastInsets && s.insets.bottom > lastInsets.bottom;
        lastInsets = s.insets; lastDisc = s.discRect;
        // A phone's sheet rose over the selected plane: turn so it stays in sight above it.
        const sel = planes.get(selectedHex);
        if (grew && mode === 'home' && sel?.az != null && !watching && edgePointer(camera(), sel.az, sel.el)) lookAt(sel);
        redraw();
      }
    }));
    let lastInsets, lastDisc, lastOccupied;

    // --- the map (map-view.js), loaded on first use ---------------------------------------------
    let mapView = null, mapLoading = null;
    async function openMap() {
      if (!mapView) {
        mapLoading ??= import('./map-view.js').then(({ createMapView }) => createMapView({
          container: root.querySelector('#map'), canvas, home: HOME, radiusNm: RADIUS_NM, phone, still,
          planes, live, reckon: (f, at) => reckon(f, at), redraw,
          get: () => ({ selectedHex, nextHex, view: store.get().view, phase, insets: store.get().insets, airports: feed?.airports?.length ? feed.airports : AIRPORTS, mapStyle: config.map, night }),
          onSelect: (hex) => select(hex),
        }));
        mapView = await mapLoading;
        disposers.push(() => mapView.dispose());
      }
      if (disposed || mode !== 'overview') return;
      mapView.show(true);
      redraw();
    }

    function setMode(m) {
      if (m === mode) return;
      mode = m;
      followSeq++;
      watching = undefined;
      anim = null;
      root.dataset.mode = m;
      store.set({ mode: m, followingHex: null, pointers: [] });
      if (m === 'overview') openMap();
      else { mapView?.show(false); lastGlKey = lastHillKey = ''; }
      redraw();
    }
    root.dataset.mode = 'home';

    // --- details: routes and aircraft, looked up by the server (server/lookup.js) ----
    const metaCache = new Map();
    function meta(hex) {
      if (!metaCache.has(hex)) {
        metaCache.set(hex, readFlight(hex)
          .then((f) => { if (f.status !== 'ok' && f.status !== 'none') metaCache.delete(hex); return f; })
          .catch(() => (metaCache.delete(hex), {})));
      }
      return metaCache.get(hex);
    }
    function showMeta(p) {
      meta(p.ac.hex).then((m) => {
        p.meta = m;
        nameOf(p);
        emit();
        if (m.status === 'pending' && selectedHex === p.hex) later(() => selectedHex === p.hex && showMeta(p), 3000);
      });
    }
    // Origin/destination per callsign, from the server's snapshot (server/app.js): undefined =
    // pending, null = not on file (or no callsign), 'error' = lookup failed, retried by the server.
    const routes = new Map();
    const route = (cs) => (cs ? routes.get(cs) : null);
    const code = (a) => a.code;
    const leg = (r) => (r && r !== 'error' && r.origin ? `${code(r.origin)} → ${code(r.destination)}` : null);
    const latLon = (a) => ({ lat: a.lat, lon: a.lon });

    // Each snapshot from watchAircraft (core/api.js): the server's event stream, or polling.
    function poll(next) {
      if (disposed) return;
      feed = next;
      store.set({ feedError: null });
      const seen = new Set();
      routes.clear();
      for (const a of feed.ac) {
        const fix = toFix(a);
        if (!fix) continue;
        seen.add(a.hex);
        if (a.flight?.trim()) routes.set(a.flight.trim(), a.route);
        updatePlane(planes.get(a.hex) ?? addPlane(a.hex), a, fix);
      }
      for (const hex of [...planes.keys()]) if (!seen.has(hex)) removePlane(hex);
      emit();
      redraw();
    }

    // The selected plane: its card is open and it gets the ring.
    let selectedHex;
    function select(hex) {
      if (hex === selectedHex) return;
      selectedHex = hex;
      showMarker(hex);
      stopFollowing();
      const p = planes.get(hex);
      if (p) showMeta(p);
      emit();
      redraw();
    }

    // --- UI state: snapshots for the React overlay (see store.js) -----------------
    const here = (p) => closestApproach(HOME, { ...p.now, gs: 0 }); // where it is now, seen from the garden
    const r1 = (v) => Math.round(v * 10) / 10;
    const behind = (bearing, elevation, dist) => !!hiddenBy(horizon, [], bearing, elevation, dist);

    function selectedSnapshot() {
      const p = planes.get(selectedHex);
      if (!p?.now) return null;
      const a = p.ac, now = p.now, m = p.meta?.aircraft, r = route(a.flight?.trim());
      const c = p.fix.known ? closestApproach(HOME, now) : null, h = here(p);
      const end = (x) => ({ code: code(x), city: x.city });
      return {
        hex: a.hex, name: p.name, dest: p.dest, callsign: callsign(a), type: a.t ?? m?.icaoType, registration: a.r ?? m?.registration,
        squawk: a.squawk, airline: (r && r !== 'error' && r.airline) || null,
        aircraft: a.model ?? (m?.type ? `${m.manufacturer ?? ''} ${m.type}`.trim() : a.desc),
        photo: m?.photo, metaStatus: p.meta?.status ?? 'pending', source: a.src, own: !!feed?.sources.find((s) => s.id === a.src)?.own,
        route: r === 'error' ? 'error' : r && {
          origin: end(r.origin), destination: end(r.destination),
          progress: routeProgress(latLon(r.origin), latLon(r.destination), now),
        },
        level: level(a, p.fix), altFt: typeof a.alt_baro === 'number' ? a.alt_baro : Math.round(p.fix.alt / FT),
        gs: a.gs, track: p.fix.known ? p.fix.track : null, vs: a.baro_rate ?? a.geom_rate ?? 0,
        now: { dist: Math.round(h.dist), bearing: r1(h.bearing), elevation: r1(h.elevation), hidden: hiddenBy(horizon, BLOCKED, p.az, p.el, p.hd) },
        approaching: c ? c.t > 0 : null,
        closest: c && c.t > 0 && c.t < PASS_HORIZON_S
          ? { t: Math.floor(c.t), dist: Math.round(c.dist), bearing: r1(c.bearing), elevation: r1(c.elevation) } : null,
      };
    }

    // Can you see a point of the sky from here: above minElev, clear of the blocked sectors and the hills.
    const see = (bearing, elevation, dist) => visible(bearing, elevation, settings.minElev, BLOCKED, (b, e) => behind(b, e, dist));
    // The pass's viewing window (windows.js), sampled once per fix and again when the hills, minElev
    // or the ground height change, kept in epoch ms and given out in seconds from t. null for a
    // turning plane (its straight track is fiction) and once the window is over.
    function windowOf(p, t) {
      if (p.turn > TURN_DEG_S) return null;
      const key = `${p.fix.t} ${horizonVersion} ${settings.minElev} ${HOME.alt}`;
      if (p.winKey !== key) {
        p.winKey = key;
        const from = Math.max(0, (t - p.fix.t) / 1000);
        const w = viewingWindow(HOME, p.fix, see, { from, to: from + PASS_HORIZON_S, minElev: settings.minElev });
        p.win = w && { ...w, start: p.fix.t + w.start * 1000, end: p.fix.t + w.end * 1000, best: p.fix.t + w.best * 1000 };
      }
      const w = p.win, s = (ms) => Math.max(0, Math.floor((ms - t) / 1000));
      return w && w.end > t ? { start: s(w.start), end: s(w.end), best: s(w.best), elevation: r1(w.elevation), bearing: r1(w.bearing) } : null;
    }

    const passRow = (p, c, n, w) => {
      const a = p.ac, r = route(a.flight?.trim());
      return {
        hex: a.hex, name: p.name, dest: p.dest, callsign: callsign(a), type: a.t ?? null, registration: a.r ?? null,
        airline: (r && r !== 'error' && r.airline) || null, aircraft: a.model ?? a.desc ?? null, leg: leg(r),
        t: Math.floor(c.t), dist: Math.round(c.dist), bearing: r1(c.bearing), elevation: r1(c.elevation), alt: Math.round(c.alt),
        track: p.fix.track, origin: r?.origin && code(r.origin), destination: r?.destination && code(r.destination),
        originCity: r?.origin?.city, destinationCity: r?.destination?.city,
        from: r1(n.bearing), nowDist: Math.round(n.dist), nowElev: r1(n.elevation),
        turning: p.turn > TURN_DEG_S, approx: (w ? w.best : c.t) > APPROX_S || p.turn > TURN_DEG_S,
        sunlit: sunlitAbove(sunAlt, c.alt - ground),
        ...(w && { window: w }),
      };
    };

    function emphasize(passes, all) {
      const strong = strongSet(passes, selectedHex);
      for (const { p, n } of all) {
        p.strong = strong.has(p.hex);
        p.dot = wantsDot({ distance: Math.hypot(n.dist, p.now.alt - HOME.alt), dot: p.dot });
      }
    }

    function emit() {
      if (disposed) return;
      const t = Date.now();
      for (const [hex, p] of planes) if (t - p.fix.t > STALE_MS) removePlane(hex); // feed gone quiet
      for (const p of planes.values()) live(p, t);
      const all = [...planes.values()].filter((p) => p.now).map((p) => ({ p, c: closestApproach(HOME, p.now), n: here(p) }));
      // A pass comes within PASS_KM and can be seen for a while on the way (its window), or at
      // least at its closest. In order of the best projected view.
      const passes = all
        .filter(({ p, c }) => p.fix.known && c.t > -300 && c.t < PASS_HORIZON_S && c.dist < PASS_KM * 1000)
        .map((x) => ({ ...x, w: windowOf(x.p, t) }))
        .filter(({ c, w }) => keepPass(c, w, see))
        .sort((a, b) => (a.w?.best ?? a.c.t) - (b.w?.best ?? b.c.t))
        .slice(0, MAX_PASSES)
        .map(({ p, c, n, w }) => passRow(p, c, n, w));
      const featured = store.get().featuredHex;
      nextHex = passes.some((p) => p.hex === featured) ? featured : passes[0]?.hex;
      if (updateSky()) { lastHillKey = ''; redraw(); }
      emphasize(passes, all);
      const r = ambientTick(amb, t, {
        enabled: settings.ambient, next: nextHex, present: planes.has(amb.hex),
        blocked: mode !== 'home' || !!selectedHex || !!watching || !!settings.orient || covered || look.isInteracting(),
      });
      amb = r.state;
      ambientEffect(r.effect);
      const sel = planes.get(selectedHex), sc = sel?.now && sel.fix.known && closestApproach(HOME, sel.now);
      aheadUntil = sc && sc.t > 0 && sc.t < PASS_HORIZON_S ? t + sc.t * 1000 : 0;
      const sources = feed?.sources ?? [], at = Math.max(0, ...sources.map((s) => s.at)), receiver = sources.find((s) => s.own);
      store.set({
        sun: { alt: Math.round(sunAlt), phase }, home: { lat: HOME.lat, lon: HOME.lon },
        passes, passKm: PASS_KM, airports: feed?.airports ?? [], hasAirports: AIRPORTS.length > 0 || feed?.airports?.length > 0,
        // the radar disc: where everything is, to 1° and 100 m
        sky: all.map(({ p, n }) => ({ hex: p.hex, b: Math.round(n.bearing), d: Math.round(n.dist / 100) * 100 })),
        selectedHex, selected: selectedSnapshot(),
        status: at ? {
          count: planes.size, radiusNm: RADIUS_NM, age: Math.round((t - at) / 1000),
          receiver: receiver && { ...receiver, age: receiver.at ? Math.round((t - receiver.at) / 1000) : null },
        } : null,
      });
    }
    every(emit, 1000);

    // The view, for the overlay: edge pointers, radar disc wedge, recentre. The store hears about
    // it only when something visible changed (to the degree, pointers to 5°).
    let viewKey = '', pointersKey = '';
    const round5 = (v) => Math.round(v / 5) * 5;
    function emitView() {
      const cam = camera();
      const sel = planes.get(selectedHex), target = sel ?? planes.get(nextHex);
      const pointer = target?.az != null && edgePointer(cam, target.az, target.el);
      const pointers = pointer ? [{ hex: target.hex, name: target.name, selected: target === sel, side: pointer.side, turn: round5(pointer.turn), look: round5(pointer.look) }] : [];
      const l = unproject(cam, 0, cam.cy), r = unproject(cam, W, cam.cy);
      const hfov = ((azOf(r[0], r[1]) - azOf(l[0], l[1]) + 360) % 360) || 360;
      const v = { heading: Math.round(norm(view.heading)), pitch: Math.round(view.pitch), fov: Math.round(hfov) };
      const vk = `${v.heading} ${v.pitch} ${v.fov}`, pk = JSON.stringify(pointers);
      if (vk === viewKey && pk === pointersKey) return;
      viewKey = vk; pointersKey = pk;
      store.set({ view: { ...v, off: offDefault(view, { pitch: homePitch(), fov: DEFAULT_FOV }) }, pointers });
    }

    Object.assign(actions, {
      setMode,
      recentre,
      // look: also turn to it when it is out of sight (a tap on a list row).
      select: (hex, { look: turn = false } = {}) => {
        const p = planes.get(hex);
        if (!p) return false;
        select(hex);
        if (turn && (mode === 'overview' ? !mapView?.inSight(hex) : !p.on || (p.az != null && edgePointer(camera(), p.az, p.el)))) lookAt(p);
        return true;
      },
      lookAt: (hex) => planes.has(hex) && lookAt(planes.get(hex)),
      follow: (hex) => planes.has(hex) && follow(planes.get(hex)),
      unfollow: () => { stopFollowing(); mapView?.unfollow(); },
      deselect: () => select(undefined),
      zoom,
      setOrientation,
      mapCentre: () => (mode === 'overview' ? mapView?.centre() : null),
    });
    disposers.push(() => { for (const key of Object.keys(actions)) delete actions[key]; });

    resize();
    store.set({ ready: true, mode: 'home', hasAirports: AIRPORTS.length > 0 });
    redraw();

    watchAircraft({
      signal, isActive, onData: poll,
      onError(e) {
        if (disposed) return;
        store.set({ feedError: e.message || String(e) });
        console.warn('aircraft feed', e);
      },
    });
  } catch (error) {
    dispose();
    throw error;
  }
}
