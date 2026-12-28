import { createTracker, PASS_KM } from '../core/tracker.js';
import { store, actions } from './store.js';
import { attachLookControls } from './look-controls.js';
import { NO_GEOID } from '../core/geoid.js';
import { loadGeoid } from './geoid-load.js';
import { renderInterval } from '../core/cadence.js';
import { skyNow } from './clock.js';
import { sunPosition } from '../core/sun.js';
import { phaseOf } from '../core/theme.js';
import { hiddenBy, skylineRound } from '../core/horizon.js';
import { loadHorizon } from './horizon-load.js';
import { onSkyFirst, skyFirst } from './sky-first.js';

// The planes around you and what is chosen among them, with one of two views on them: the sky
// (sky-view.js) on phones, the map (map-view.js) on a desk and wherever it is opened. A view is loaded
// the first time it is shown. Pushes snapshots to the React overlay through store.js and fills `actions`.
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
    const phone = matchMedia('(pointer: coarse)').matches;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let settings = store.get().settings;
    const { radiusNm: RADIUS_NM, blocked: BLOCKED, airports: AIRPORTS } = config;
    const geoid = await loadGeoid().catch((e) => (console.warn('geoid unavailable, heights off by up to 100 m', e), NO_GEOID));
    signal.throwIfAborted();

    // The aircraft and where they are from here (core/tracker.js). A plane that goes takes its card along.
    const tracker = createTracker({ location: config.location, blocked: BLOCKED, geoid, onRemove: (hex) => { if (selectedHex === hex) select(undefined); } });
    const { planes, home: HOME } = tracker;
    // bench/run.js: frame times and when the first plane is drawn.
    const bench = globalThis.__planeGazingBench?.({ planes, horizon: () => tracker.horizon, camera: () => views.home?.camera(), view: () => views.home?.look, actions, store });
    store.set({ horizon: config.elevation ? 'loading' : 'none', skyline: null });
    loadHorizon(config, geoid, { signal }).then((h) => {
      if (disposed) return;
      tracker.setHorizon(h.horizon, h.ground);
      store.set({ horizon: h.state, skyline: h.horizon.flat ? null : skylineRound(h.horizon, BLOCKED) });
      bench?.horizon?.(h.state);
      redraw();
    }).catch(() => {});

    // --- the view: the sky or the map, on one canvas ------------------------------------------
    const root = document.getElementById('view'), canvas = root.querySelector('#sky');
    let W = 0, H = 0, dpr = 1;
    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const d = Math.min(devicePixelRatio || 1, settings.lowPower ? 1 : 2);
      if (w === W && h === H && d === dpr) return false;
      W = w; H = h; dpr = d;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      for (const v of Object.values(views)) v.resize?.({ W, H, dpr });
      return true;
    }
    const resized = new ResizeObserver(() => { if (resize()) redraw(); });
    resized.observe(canvas);
    disposers.push(() => resized.disconnect());

    // What both views are given. Theirs in return, `?` where only one has it: show(on), draw(now),
    // drag(dx, dy), step(right, up), zoom(factor, at), tap(x, y), takeOver(), recentre(), follow(hex),
    // unfollow(), lookAt(hex), inSight(hex), moving(), busy(), pxPerS(), dispose(), resize?(size),
    // tick?(t, look), covering?(), wakeIn?(now), at?(x, y), hover?(at), centre?(), setOrientation?(on).
    const shared = {
      root, canvas, tracker, blocked: BLOCKED, geoid, radiusNm: RADIUS_NM, phone, still, bench, mapStyle: config.map, redraw,
      size: () => ({ W, H, dpr }), settings: () => settings, covered: () => covered, light: () => light,
      selected: () => selectedHex, next: () => nextHex, isInteracting: () => look.isInteracting(),
      airports: () => (feed?.airports?.length ? feed.airports : AIRPORTS), onSelect: (hex) => select(hex),
    };
    const LOAD = {
      home: () => import('./sky-view.js').then((m) => m.createSkyView(shared)),
      overview: () => import('./map-view.js').then((m) => m.createMapView(shared)),
    };
    const views = {}, loading = {};
    let mode = null, view = null; // null until the first one is there
    async function setMode(wanted) {
      const m = skyFirst() ? wanted : 'overview'; // a desk has no sky to go back to
      if (m === mode) return;
      stopFollowing();
      mode = m;
      view?.show(false);
      view = null;
      root.dataset.mode = m;
      store.set({ mode: m });
      views[m] ??= await (loading[m] ??= LOAD[m]());
      if (disposed) return dropViews();
      if (mode !== m) return;
      view = views[m];
      view.show(true);
      emit();
      redraw();
    }
    const dropViews = () => { for (const m of Object.keys(views)) { views[m].dispose(); delete views[m]; } };
    disposers.push(dropViews);
    disposers.push(onSkyFirst(() => setMode(skyFirst() ? 'home' : 'overview')));

    // --- the sun, from the clock (?at= previews too): how light it is ---------------------------
    let light;
    function updateLight() {
      const t = skyNow(), minute = Math.floor(t / 60000);
      if (minute === light?.minute) return false;
      const sun = sunPosition(t, HOME.lat, HOME.lon);
      light = { minute, sun, phase: phaseOf(sun.altitude) };
      return true;
    }
    updateLight();

    // --- input --------------------------------------------------------------------------------
    // Follow is separate from selecting, so you can read several flight cards without the view moving.
    function follow(hex) {
      store.set({ followingHex: hex });
      view?.follow(hex);
    }
    function stopFollowing() {
      if (!store.get().followingHex) return;
      view?.unfollow();
      store.set({ followingHex: null });
    }
    // Turn or move to a plane once, without following it: an edge pointer or a list row was tapped.
    function lookAt(hex) {
      stopFollowing();
      view?.lookAt(hex);
    }
    const takeOver = () => { stopFollowing(); view?.takeOver(); };
    const zoom = (factor, at) => view?.zoom(factor, at); // > 1 zooms out
    const look = attachLookControls(canvas, {
      isHome: () => true, takeOver, zoom,
      rotate: (dx, dy) => view?.drag(dx, dy),
      tap: (x, y) => view?.tap(x, y),
    });
    disposers.push(() => look.dispose());
    // The plane under the mouse, on the map or in the horizon under it: shown in both.
    const point = (hex, at) => { const way = view?.hover?.(hex ? null : at); canvas.style.cursor = hex || way ? 'pointer' : ''; store.set({ pointed: hex ?? null }); };
    listen(canvas, 'pointermove', (e) => { if (e.pointerType === 'mouse' && !look.isInteracting() && view?.at) point(view.at(e.offsetX, e.offsetY), { x: e.offsetX, y: e.offsetY }); });
    listen(canvas, 'pointerleave', () => point(null));

    // Keyboard: arrows look around or move the map, + and - zoom. Not while typing or inside a panel.
    const TURN_KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    listen(window, 'keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || covered || e.target.closest?.('input, textarea, select, [role=dialog]')) return;
      const turn = TURN_KEYS[e.key];
      if (turn) {
        e.preventDefault();
        stopFollowing();
        view?.step(...turn);
      } else if (e.key === '+' || e.key === '=') zoom(0.8);
      else if (e.key === '-') zoom(1.25);
    });

    listen(canvas, 'wheel', (e) => {
      e.preventDefault();
      zoom(1 + Math.min(100, Math.max(-100, e.deltaY)) * 0.0015, { x: e.offsetX, y: e.offsetY });
    }, { passive: false });

    let nextHex; // the next pass over home, from the last emit()

    // --- the frame loop: on demand -------------------------------------------------------------
    // A frame is drawn when something visible changed (input, new positions, the selection) and
    // otherwise at the pace the fastest plane on screen needs (cadence.js): nothing runs freely.
    let covered = false, lastFrame = 0;
    function redraw() { if (!raf && !disposed) raf = requestAnimationFrame(frame); }
    function frame(now) {
      raf = 0;
      clearTimeout(frameTimer); frameTimer = 0;
      if (!isActive()) return; // visibilitychange asks again
      // Low power: 30 fps at most. Phones too, unless someone is moving the view or it is moving itself.
      const moving = view?.moving() || look.isInteracting();
      if ((settings.lowPower || (phone && !moving)) && now - lastFrame < 30) { redraw(); return; }
      lastFrame = now;
      const t0 = performance.now();
      updateLight();
      view?.draw(now);
      bench?.frame?.(performance.now() - t0, mode);
      const busy = !!view?.busy() || look.isInteracting();
      if (covered && !busy) return;
      const iv = busy ? 0 : Math.min(renderInterval({ covered, busy: false, pxPerS: view?.pxPerS() ?? 0 }), (view?.wakeIn?.(now) ?? Infinity) / 1000);
      if (iv === 0) redraw();
      else if (iv < Infinity) frameTimer = setTimeout(redraw, iv * 1000);
    }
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
      if (s.occupied !== lastOccupied || s.pointed !== lastPointed || s.flown !== lastFlown || s.flownInfo !== lastWays || s.heard !== lastHeard || s.heardInfo !== lastGround) { lastOccupied = s.occupied; lastPointed = s.pointed; lastFlown = s.flown; lastWays = s.flownInfo; lastHeard = s.heard; lastGround = s.heardInfo; redraw(); }
      if (s.insets !== lastInsets || s.discRect !== lastDisc) {
        const grew = lastInsets && s.insets.bottom > lastInsets.bottom;
        lastInsets = s.insets; lastDisc = s.discRect;
        if (grew) view?.covering?.();
        redraw();
      }
    }));
    let lastInsets, lastDisc, lastOccupied, lastPointed, lastFlown = null, lastWays = null, lastHeard = null, lastGround = null;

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
        tracker.setMeta(p, m);
        emit();
        if (m.status === 'pending' && selectedHex === p.hex) later(() => selectedHex === p.hex && showMeta(p), 3000);
      });
    }

    // Each snapshot from watchAircraft (core/api.js): the server's event stream, or polling.
    function poll(next) {
      if (disposed) return;
      feed = next;
      store.set({ feedError: null });
      tracker.update(feed, Date.now());
      emit();
      redraw();
    }

    // The selected plane: its card is open and it gets the ring.
    let selectedHex;
    function select(hex) {
      if (hex === selectedHex) return;
      selectedHex = hex;
      stopFollowing();
      const p = planes.get(hex);
      if (p) showMeta(p);
      emit();
      redraw();
    }

    // --- UI state: snapshots for the React overlay (see store.js) -----------------
    function emit() {
      if (disposed) return;
      if (updateLight()) redraw();
      const t = Date.now(), sunAlt = light.sun.altitude, minElev = store.get().standIn?.minElev ?? settings.minElev;
      const { all, passes } = tracker.look(t, { minElev, sunAlt });
      const featured = store.get().featuredHex;
      nextHex = passes.some((p) => p.hex === featured) ? featured : passes[0]?.hex;
      // On a desk the horizon is under the map: where every plane stands in your sky, and which ones the hills hide.
      const desk = !skyFirst();
      if (desk) for (const { p } of all) p.hidden = hiddenBy(tracker.horizon, BLOCKED, p.az, p.el, p.hd);
      view?.tick?.(t, { all, passes });
      const ahead = desk && selectedHex ? tracker.ahead(selectedHex, t, minElev) : null;
      const sources = feed?.sources ?? [], at = Math.max(0, ...sources.map((s) => s.at)), receiver = sources.find((s) => s.own);
      store.set({
        sun: { alt: Math.round(sunAlt), phase: light.phase }, home: { lat: HOME.lat, lon: HOME.lon },
        passes, passKm: PASS_KM, airports: feed?.airports ?? [], hasAirports: AIRPORTS.length > 0 || feed?.airports?.length > 0,
        // the radar disc: where everything is, to 1° and 100 m
        sky: all.map(({ p, n }) => ({ hex: p.hex, b: Math.round(n.bearing), d: Math.round(n.dist / 100) * 100 })),
        around: desk ? all.map(({ p }) => ({ hex: p.hex, name: p.name, az: tenth(p.az), el: tenth(p.el), hidden: !!p.hidden })) : [],
        selectedHex, selected: tracker.snapshot(selectedHex), ahead: ahead && { ...ahead, at: t },
        status: at ? {
          count: planes.size, radiusNm: RADIUS_NM, age: Math.round((t - at) / 1000),
          receiver: receiver && { ...receiver, age: receiver.at ? Math.round((t - receiver.at) / 1000) : null },
        } : null,
      });
    }
    every(emit, 1000);
    const tenth = (v) => Math.round(v * 10) / 10;

    Object.assign(actions, {
      setMode,
      recentre: () => { stopFollowing(); view?.recentre(); },
      // look: also turn to it when it is out of sight (a tap on a list row).
      select: (hex, { look: turn = false } = {}) => {
        const p = planes.get(hex);
        if (!p) return false;
        select(hex);
        if (turn && !view?.inSight(hex)) lookAt(hex);
        return true;
      },
      lookAt: (hex) => planes.has(hex) && lookAt(hex),
      follow: (hex) => planes.has(hex) && follow(hex),
      unfollow: stopFollowing,
      deselect: () => select(undefined),
      zoom,
      setOrientation: async (on) => views.home?.setOrientation(on) ?? false,
      mapCentre: () => view?.centre?.() ?? null,
    });
    disposers.push(() => { for (const key of Object.keys(actions)) delete actions[key]; });

    resize();
    await setMode('home');
    if (disposed) return;
    store.set({ ready: true, hasAirports: AIRPORTS.length > 0 });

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
