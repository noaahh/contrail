// The sky from where you stand, drawn: its colours and stars on the GPU (sky-gl.js), the hills, moon and
// compass on a 2D canvas redrawn only when the view moves, and the planes on the scene's canvas, redrawn as
// often as they need. Loaded and started the first time it is shown, so a desktop never does (sky-first.js).
import { airportMiddle } from '../core/airports.js';
import { closestApproach } from '../core/predict.js';
import { advance, PASS_HORIZON_S, reckon } from '../core/tracker.js';
import { angularSpeed } from '../core/cadence.js';
import { placeLabel, strongSet, wantsDot, wantsLabel, DOT_M, FADE_M, FAR_M } from '../core/labels.js';
import { edgePointer, framePitch, homeHorizonRow, offDefault, pitchForHorizon } from '../core/view.js';
import { countdown, norm } from '../core/words.js';
import { SUN_R } from '../core/sun.js';
import { azOf, createCamera, dirOf, elOf, onScreen, project, pxPerDeg, unproject } from '../core/projection.js';
import { hiddenBy, refractionLift, skylineAt } from '../core/horizon.js';
import { limitingMagnitude, moonPosition, parseStars, refract, starMatrix } from '../core/astro.js';
import { mix, prepare, skyColor, skyTexture, sunColor, css } from '../core/sky-color.js';
import { store, setSetting } from './store.js';
import { askCompass, watchCompass } from './orientation.js';
import { skyNow } from './clock.js';
import { initial as ambientInitial, input as ambientInput, tick as ambientTick, TURN_MS } from './ambient.js';
import { createSkyGL } from './sky-gl.js';
import * as draw from './sky-draw.js';

const STARS_URL = new URL('../core/assets/stars.bin', import.meta.url);
const RAD = Math.PI / 180, STROBE_MS = 1500;

// c: what the scene shares with its views (scene.js). Returns the same kind of view as map-view.js.
export function createSkyView(c) {
  const { root, canvas, tracker, blocked, phone, still, redraw } = c;
  const { planes, live, home: HOME } = tracker;
  const glCanvas = root.querySelector('#sky-gl'), hillCanvas = root.querySelector('#sky-hills');
  const gl = createSkyGL(glCanvas), hctx = hillCanvas.getContext('2d'), ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, glDpr = 1, on = false, disposed = false;
  function resize(size) {
    ({ W, H, dpr } = size);
    glDpr = Math.min(dpr, phone || c.settings().lowPower ? 1 : 1.5);
    for (const [el, k] of [[hillCanvas, dpr], [glCanvas, glDpr]]) { el.width = Math.round(W * k); el.height = Math.round(H * k); }
    lastGlKey = lastHillKey = '';
  }
  fetch(STARS_URL).then((r) => r.arrayBuffer()).then((b) => { if (!disposed && gl) { gl.setStars(parseStars(new Uint8Array(b))); lastGlKey = ''; redraw(); } })
    .catch((e) => console.warn('stars unavailable', e));

  // --- the sky: sun, moon, colours, stars, from the clock (?at= previews too) ----------------
  let sky, sunAlt, sunDir, moon, skyBytes, skyMinute = -1, stars, lim = 0, skyVersion = 0, night = false, phase = 'night';
  let lastGlKey = '', lastHillKey = '';
  function updateSky() {
    const { minute, sun: s, phase: now } = c.light();
    if (minute === skyMinute) return;
    skyMinute = minute;
    const t = skyNow(), m = moonPosition(t, HOME.lat, HOME.lon);
    sunAlt = s.altitude; phase = now; night = sunAlt < -6;
    moon = { ...m, apparent: [m.azimuth, refract(m.altitude)] };
    sky = prepare({ sun: { alt: s.altitude, az: s.azimuth }, moon: { alt: m.altitude, az: m.azimuth, lit: m.lit } });
    sunDir = dirOf(s.azimuth, refract(s.altitude));
    skyBytes = skyTexture(sky, skyBytes);
    gl?.setSky(skyBytes);
    stars = starMatrix(t, HOME.lat, HOME.lon);
    lim = limitingMagnitude(s.altitude);
    skyVersion++;
    lastHillKey = '';
  }
  updateSky();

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
  const sun0 = c.light().sun;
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

  function unfollow() {
    followSeq++;
    watching = undefined;
    anim = null;
  }

  function turn(right, up) {
    view.heading = norm(view.heading + right);
    view.pitch = clamp(view.pitch + up, -20, 90);
    redraw();
  }
  function zoom(factor) { // > 1 zooms out
    anim = null;
    view.fov = clamp(view.fov * factor, MIN_FOV, MAX_FOV);
    redraw();
  }

  // Back to the default view: level, unzoomed, still facing the same way.
  function recentre() {
    const pitch = homePitch();
    flyTo({ pitch, fov: DEFAULT_FOV }, 1000, () => { homeApplied = pitch; });
  }

  // Phone compass: the view follows where the back of the phone points
  // (orientation.js). It starts turning once the phone points ORIENT_START away and settles
  // within ORIENT_STOP, so a phone lying still doesn't keep drawing frames for sensor noise.
  const ORIENT_START = 0.3, ORIENT_STOP = 0.02;
  let orientation, orientSettling = false, unwatchCompass = null;
  const orientTarget = () => ({ heading: norm(orientation.heading + c.settings().headingOffset), pitch: clamp(orientation.pitch, -20, 90) });
  function onOrient(o) {
    orientation = o;
    if (orientSettling || !on || watching) return;
    const t = orientTarget();
    if (Math.abs(wrap(t.heading - view.heading)) > ORIENT_START || Math.abs(t.pitch - view.pitch) > ORIENT_START) {
      orientSettling = true;
      redraw();
    }
  }
  async function setOrientation(wanted) {
    unwatchCompass?.();
    unwatchCompass = null;
    orientation = undefined;
    if (wanted) wanted = await askCompass(); // iOS asks the user; without HTTPS there is no compass
    if (disposed) return false;
    if (wanted) unwatchCompass = watchCompass(onOrient);
    setSetting('orient', wanted);
    return wanted;
  }
  if (c.settings().orient) setOrientation(true);
  function stepOrientation() {
    if (!orientation || watching || c.isInteracting()) { orientSettling = false; return; }
    if (!orientSettling) return;
    const t = orientTarget(), dh = wrap(t.heading - view.heading), dp = t.pitch - view.pitch;
    if (Math.abs(dh) < ORIENT_STOP && Math.abs(dp) < ORIENT_STOP) { orientSettling = false; return; }
    view.heading = norm(view.heading + dh * 0.2); // smoothed: raw compass readings jitter
    view.pitch += dp * 0.2;
  }

  // Where a plane is (or will be in ms), as heading and pitch to aim the view at: framed so a low
  // plane does not pull the horizon up the screen (view.js framePitch).
  function aimAt(p, ahead = 0) {
    const f = reckon(p.fix, Date.now() + ahead), v = tracker.toEnu(f.lat, f.lon, f.alt);
    return { heading: azOf(v[0], v[1]), pitch: framePitch(elOf(...v) + refractionLift(Math.hypot(v[0], v[1])), homePitch(), camera()) };
  }
  function follow(hex) {
    const p = planes.get(hex), seq = ++followSeq;
    if (!p) return;
    watching = undefined;
    flyTo(aimAt(p, 1200), 1200, () => { if (seq === followSeq && planes.get(hex) === p) watching = p; });
  }
  // Turn to a plane once: an edge pointer or a list row was tapped.
  function lookAt(hex) {
    const p = planes.get(hex);
    if (p) flyTo(aimAt(p, 1500), 1500);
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
  const TOUCHES = ['pointerdown', 'wheel', 'keydown', 'touchstart'];
  for (const type of TOUCHES) addEventListener(type, ambientTouched, { capture: true, passive: true });
  function stepTracking() {
    const p = !anim && (watching ?? (ambientHex && planes.get(ambientHex)));
    if (!p?.enu) return;
    view.heading = p.az; view.pitch = clamp(framePitch(p.el, homePitch(), camera()), -20, 90);
  }

  // --- drawing the sky ----------------------------------------------------------------------
  let compassShift = 0, pxPerS = 0, hits = [];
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
    draw.drawHills(hctx, cam, tracker.horizon, sky, phase);
    draw.drawBlocked(hctx, cam, blocked, sky);
    const names = []; for (const ap of airportMarks()) draw.drawAirportMark(hctx, cam, ap, names);
    const { top = 0, bottom = 0 } = store.get().insets;
    compassShift = draw.drawCompass(hctx, cam, { lo: top + 40, hi: H - bottom - 8, avoid: [store.get().discRect].filter(Boolean) });
  }
  // Airports within 60 km, on the hills at their bearing: small, quiet context.
  let apMarks = null, apKey = '';
  function airportMarks() {
    const list = c.airports(), key = `${list.map((a) => a.icao).join()}|${tracker.horizonVersion}`;
    if (key === apKey) return apMarks;
    apKey = key;
    apMarks = list.flatMap((ap) => {
      const mid = airportMiddle(ap);
      if (!mid) return [];
      const v = tracker.toEnu(mid.lat, mid.lon, tracker.ground), hd = Math.hypot(v[0], v[1]);
      if (hd > 60000 || hd < 1500) return [];
      const az = azOf(v[0], v[1]);
      return [{ az, el: Math.max(skylineAt(tracker.horizon, az, hd), elOf(...v)) + 0.2, name: ap.name, hd }];
    }).sort((a, b) => a.hd - b.hd); // the nearest keeps its name where two would collide
    return apMarks;
  }

  function drawSky(now) {
    const cam = camera(), ms = Date.now(), { horizon } = tracker;
    const camKey = `${W}x${H}@${dpr} ${view.heading.toFixed(3)} ${view.pitch.toFixed(3)} ${view.fov.toFixed(3)} ${cam.top} ${cam.bottom}`;
    const glKey = `${camKey} ${skyVersion}`;
    if (gl && glKey !== lastGlKey) {
      lastGlKey = glKey;
      gl.draw(cam, glDpr, { sun: sunDir, sunR: SUN_R, sunColor: sunColor(sunAlt), sunOn: sunDir[2] > -0.03 ? 1 : 0, starMatrix: stars, lim, starAlpha: lim > 0 ? 1 : 0 });
    }
    drawStatic(cam, `${glKey} ${tracker.horizonVersion} ${apKey} ${JSON.stringify(store.get().discRect)}`);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const sel = planes.get(c.selected());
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
      p.hidden = hiddenBy(horizon, blocked, p.az, p.el, p.hd);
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
      const selected = p.hex === c.selected(), dot = p.dot && !p.strong;
      if (dot) {
        // Further still, a little smaller and fainter: depth, and a quieter band along the horizon.
        const high = p.now.alt - tracker.ground > 7500, far = clamp((p.dist - DOT_M) / 70000, 0, 1);
        draw.drawFar(ctx, {
          x: p.sx, y: p.sy, rot: p.rot, k: farK * (1 - 0.2 * far), tone, lights: night, beacon: strobe, hidden: !!p.hidden,
          alpha: (p.hidden ? 0.3 : 1) * (1 - 0.45 * far),
          stub: high && stubImage && !p.hidden ? 15 * farK : 0, stubImage,
        });
      } else {
        const landing = night && p.now.alt - tracker.ground < 2500 && p.fix.vs < -1.5;
        draw.drawPlane(ctx, {
          x: p.sx, y: p.sy, size: p.size, rot: p.rot, color: selected ? draw.AMBER : draw.INK, night, landing,
          strobe, hidden: !!p.hidden, alpha: p.hidden ? 0.5 : 1,
        });
      }
      hits.push({ hex: p.hex, x: p.sx, y: p.sy, r: Math.max(phone ? 26 : 16, p.size * 0.7) });
    }
    if (shown.length && !firstDrawn) { firstDrawn = true; c.bench?.aircraft?.(); }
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
    const altAgl = p.now.alt - tracker.ground, high = altAgl > 7500, mid = altAgl > 3000;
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
    const alpha = (high ? 0.55 : mid ? 0.32 : 0.18) * look.k * (p.hidden ? 0.4 : 1) * (p.hex === c.selected() ? 1.3 : 1);
    draw.drawContrail(ctx, trailPts, { width, alpha: Math.min(0.8, alpha), color: look.color });
  }

  function drawAheadPath(cam, p, ms) {
    const left = (aheadUntil - ms) / 1000;
    if (!p?.now || left <= 0) return;
    const pts = [], f = {}, v = [0, 0, 0];
    for (let i = 0; i < AHEAD_N; i++) {
      advance(p.now, (left * i) / (AHEAD_N - 1), f);
      const q = project(cam, ...tracker.toEnu(f.lat, f.lon, f.alt, v), {});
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
      .sort((a, b) => ((b.hex === c.selected()) - (a.hex === c.selected())) || (b.strong - a.strong) || a.dist - b.dist);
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
      const drawn = draw.drawLabel(ctx, box.x + box.w / 2, box.y, lines, { strong, alpha: alpha * (p.hidden && !strong ? 0.6 : 1), accent: p.hex === c.selected() });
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
    c.onSelect(best ?? undefined);
  }

  // The view, for the overlay: edge pointers, radar disc wedge, recentre. The store hears about
  // it only when something visible changed (to the degree, pointers to 5°).
  let viewKey = '', pointersKey = '';
  const round5 = (v) => Math.round(v / 5) * 5;
  function emitView() {
    const cam = camera();
    const sel = planes.get(c.selected()), target = sel ?? planes.get(c.next());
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

  // --- what the scene asks of a view ----------------------------------------------------------
  // Once a second and with each selection: what is emphasised, the way to the closest point, and the ambient watch.
  function tick(t, { all, passes }) {
    const selected = c.selected(), strong = strongSet(passes, selected);
    for (const { p, n } of all) {
      p.strong = strong.has(p.hex);
      p.dot = wantsDot({ distance: Math.hypot(n.dist, p.now.alt - HOME.alt), dot: p.dot });
    }
    showMarker(selected);
    const r = ambientTick(amb, t, {
      enabled: c.settings().ambient, next: c.next(), present: planes.has(amb.hex),
      blocked: !on || !!selected || !!watching || !!c.settings().orient || c.covered() || c.isInteracting(),
    });
    amb = r.state;
    ambientEffect(r.effect);
    const sel = planes.get(selected), sc = sel?.now && sel.fix.known && closestApproach(HOME, sel.now);
    aheadUntil = sc && sc.t > 0 && sc.t < PASS_HORIZON_S ? t + sc.t * 1000 : 0;
  }
  const outOfView = (p) => p?.az != null && !!edgePointer(camera(), p.az, p.el);

  resize(c.size());
  return {
    camera, look: view, resize, tick, zoom, tap: tapSky, follow, unfollow, lookAt, recentre, setOrientation,
    show(shown) {
      if (on === shown) return;
      on = shown;
      unfollow();
      lastGlKey = lastHillKey = viewKey = '';
      if (!on) store.set({ pointers: [] });
    },
    draw(now) {
      updateSky();
      keepHome();
      stepAnim(now);
      stepOrientation();
      stepTracking();
      if (night && !still.matches) {
        const period = Math.floor(Date.now() / STROBE_MS);
        if (period !== strobePeriod) { strobePeriod = period; strobeUntil = now + 90; }
      }
      drawSky(now);
      emitView();
    },
    takeOver() {
      anim = null;
      if (c.settings().orient) setOrientation(false); // or the compass snaps back
    },
    drag(dx, dy) {
      const k = view.fov / Math.max(W, H);
      turn(-dx * k, dy * k);
    },
    step(right, up) { anim = null; turn(right * 5, up * 5); },
    inSight: (hex) => !!planes.get(hex)?.on && !outOfView(planes.get(hex)),
    // A phone's sheet rose over the selected plane: turn so it stays in sight above it.
    covering() { if (!watching && outOfView(planes.get(c.selected()))) lookAt(c.selected()); },
    // moving: it moves by itself. busy: every frame counts, also while it stays on a plane.
    moving: () => !!anim || orientSettling || performance.now() < busyUntil,
    busy: () => !!anim || orientSettling || performance.now() < busyUntil || !!(watching ?? (ambientHex && planes.get(ambientHex)))?.enu,
    pxPerS: () => pxPerS,
    // ms until the planes' lights blink next.
    wakeIn: (now) => (!night || still.matches ? Infinity : now < strobeUntil ? strobeUntil - now : STROBE_MS - (Date.now() % STROBE_MS)),
    dispose() {
      disposed = true;
      unwatchCompass?.();
      for (const type of TOUCHES) removeEventListener(type, ambientTouched, { capture: true });
      gl?.dispose();
    },
  };
}
