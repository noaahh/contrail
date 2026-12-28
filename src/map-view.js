// The map: a plain top-down view around home, north up, like a flight tracker. The streets are an
// OpenStreetMap basemap drawn by MapLibre as a passive background (it never takes input; this
// module owns the camera and moves it with jumpTo). Planes, airports, rings and you are drawn on
// the scene's 2D canvas on top, the same way whether the basemap loaded or not: offline, or when
// tiles or WebGL fail, the map is that overlay on a plain background with a note.
// Loaded the first time the map is opened, MapLibre after that, so the sky does not pay for it.
// On a desk it also knows your horizon: lines for how far out a plane at one height is in sight from where
// you stand (core/in-sight.js), planes behind a hill drawn hollow, and the chosen plane's way on, with the
// part where you can see it well. Where planes have been (flown.js) or
// what your antenna hears (heard.js) takes the place of those lines when asked for.
import { airportMiddle, endsInUse, runwayStrips } from '../core/airports.js';
import { along, NM } from '../core/geo.js';
import { FLOWN, flownHeat, flownLines, HEARD, heardHeat, heardLines } from '../core/heat.js';
import { lineHeights, linePoints, sightLines } from '../core/in-sight.js';
import { placeLabel } from '../core/labels.js';
import { advance } from '../core/tracker.js';
import { GAP_MS } from '../core/tracks.js';
import { countdown } from '../core/words.js';
import { fromScreen, metresPerPx, rings, ringLabel, toScreen, worldX, worldY, zoomAbout, zoomFor } from '../core/mercator.js';
import { MAP_GROUND } from '../core/theme.js';
import { AMBER, BODY as PLANE, INK, SMALL_FONT, drawLabel, labelSize } from './sky-draw.js';
import { skyFirst } from './sky-first.js';
import { flownCells, isHeat, wayUntilNow } from './flown.js';
import { createFlownLayer, FLOWN_COLORS } from './flown-layer.js';
import { heardCells } from './heard.js';
import { createHeatLayer, HEARD_COLORS, SHARE_COLORS } from './heat-layer.js';
import { store } from './store.js';

const RAD = Math.PI / 180;

// c: what the scene shares with its views, see scene.js.
export function createMapView(c) {
  const { canvas, phone, still, tracker } = c, { planes, home, live } = tracker, container = c.root.querySelector('#map');
  const insets = () => store.get().insets;
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0;
  const homeZoom = () => {
    const { top = 0, bottom = 0 } = insets();
    return zoomFor(Math.min(30000, c.radiusNm * NM), Math.max(120, Math.min(W, H - top - bottom) / 2 - 24), home.lat);
  };
  // The camera: centre and zoom (MapLibre's 512 px units). Starts on you.
  const cam = { lat: home.lat, lon: home.lon, zoom: 9 };
  let started = false, moved = false, fitted = '', seen = null, before = null, followHex = null, fly = null, off = false, pxPerSec = 0, hits = [];
  const flown = createFlownLayer({ redraw: c.redraw });
  const heat = createHeatLayer();
  let spot = null; // the mouse over a heatmap
  let shownOne = null, beforeOne = null, past = { hex: null, points: [] };
  let map = null, maplibre = null, style = null, basemap = 'none'; // 'none' | 'loading' | 'ok' | 'failed'

  function view() {
    const { top = 0, bottom = 0 } = insets();
    // The centre of the uncovered area is where "centred" is: shift the true centre by half the insets.
    return { lat: cam.lat, lon: cam.lon, zoom: cam.zoom, width: W, height: H, shift: (top - bottom) / 2 };
  }
  const at = (v, lat, lon, out = {}) => { toScreen(v, lat, lon, out); out.y += v.shift; return out; };

  function setOff() {
    const v = view(), p = at(v, home.lat, home.lon), now = Math.hypot(p.x - W / 2, p.y - H / 2 - v.shift) > 40 || Math.abs(cam.zoom - homeZoom()) > 1.2;
    if (now !== off) { off = now; store.set({ mapOff: off }); }
  }

  // --- the basemap -----------------------------------------------------------------------------
  const styleFor = () => {
    const { mapStyle } = c, { phase } = c.light();
    if (!mapStyle?.style) return null;
    return (phase === 'dusk' || phase === 'night') && mapStyle.darkStyle ? mapStyle.darkStyle : mapStyle.style;
  };
  function note(text) { store.set({ mapNote: text }); }
  async function startBasemap() {
    style = styleFor();
    if (!style) { basemap = 'none'; return; }
    if (!navigator.onLine) { basemap = 'failed'; note('Offline: no streets, just the planes.'); return; }
    basemap = 'loading';
    try {
      maplibre ??= (await import('maplibre-gl')).default;
      await import('maplibre-gl/dist/maplibre-gl.css');
      map = new maplibre.Map({
        container, style, interactive: false, attributionControl: false, center: [cam.lon, cam.lat], zoom: cam.zoom,
        fadeDuration: still.matches ? 0 : 200, pixelRatio: Math.min(devicePixelRatio || 1, 2), maxTileCacheSize: 200,
      });
      let tileErrors = 0;
      map.on('error', (e) => {
        if (e.sourceId || e.tile) { if (++tileErrors > 6 && basemap !== 'ok') fail(); return; }
        console.warn('map', e.error ?? e);
        if (basemap === 'loading') fail();
      });
      map.on('load', () => { basemap = 'ok'; note(null); credits(); c.redraw(); });
      map.on('sourcedata', (e) => { if (e.sourceDataType === 'metadata') credits(); });
      map.on('idle', () => { if (tileErrors > 6 && !map.areTilesLoaded()) note('The streets did not load: the planes are still live.'); });
    } catch (e) {
      console.warn('map unavailable', e);
      fail();
    }
  }
  function fail() {
    basemap = 'failed';
    note(navigator.onLine ? 'The streets did not load: the planes are still live.' : 'Offline: no streets, just the planes.');
    map?.remove(); map = null;
    c.redraw();
  }
  // The attribution of the style's sources, as plain text and links (never the style's HTML).
  // Vector sources only know theirs once their TileJSON has loaded.
  function credits() {
    if (!map) return;
    const seen = new Set(), out = [];
    for (const id of Object.keys(map.getStyle().sources ?? {})) {
      const a = map.getSource(id)?.attribution;
      if (!a || seen.has(a)) continue;
      seen.add(a);
      const doc = new DOMParser().parseFromString(a, 'text/html');
      for (const n of doc.body.childNodes) {
        const text = n.textContent.trim();
        if (text) out.push({ text, href: n.nodeName === 'A' && /^https:\/\//.test(n.href) ? n.href : null });
      }
    }
    store.set({ mapCredits: out });
  }
  function jump() {
    if (basemap !== 'ok') return;
    const v = view(), centre = fromScreen(v, W / 2, H / 2 - v.shift);
    map.jumpTo({ center: [centre.lon, centre.lat], zoom: cam.zoom });
  }
  // Day and night styles: swapped when the phase changes, not on every frame.
  function restyle() {
    const s = styleFor();
    if (!map || s === style) return;
    style = s;
    map.setStyle(s);
  }

  // --- drawing -------------------------------------------------------------------------------
  const trailPts = [];
  function draw(now) {
    const dpr = canvas.width / Math.max(1, canvas.clientWidth);
    W = canvas.clientWidth; H = canvas.clientHeight;
    if (!started) { started = true; cam.zoom = homeZoom(); startBasemap(); }
    showSeen(store.get().seenAt);
    const ways = !seen && !!store.get().flown, only = ways ? store.get().flown.one : null;
    showOne(only);
    if (!store.get().flown) flown.forget();
    // Until someone moves the map, it keeps home in the middle at the same reach, whatever the window does.
    const free = `${W} ${H} ${insets().top} ${insets().bottom}`;
    if (free !== fitted && !moved && !fly && !seen && !only) cam.zoom = homeZoom();
    fitted = free;
    restyle();
    const ms = Date.now();
    if (fly) {
      const t = Math.min(1, (now - fly.t0) / fly.ms), k = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      cam.lat = fly.from.lat + (fly.to.lat - fly.from.lat) * k;
      cam.lon = fly.from.lon + (fly.to.lon - fly.from.lon) * k;
      cam.zoom = fly.from.zoom + (fly.to.zoom - fly.from.zoom) * k;
      if (t >= 1) fly = null;
    } else if (followHex) {
      const p = planes.get(followHex);
      if (p?.now) { live(p, ms); cam.lat = p.now.lat; cam.lon = p.now.lon; } else followHex = null;
    }
    jump();
    setOff();
    const selectedHex = c.selected(), nextHex = c.next(), { phase } = c.light(), desk = !skyFirst(), look = !desk && store.get().view, pointed = desk ? store.get().pointed : null, dark = phase === 'dusk' || phase === 'night';
    hits = [];
    pxPerSec = 0;
    const v = view();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (basemap !== 'ok') { ctx.fillStyle = MAP_GROUND[phase] ?? MAP_GROUND.night; ctx.fillRect(0, 0, W, H); }
    if (seen) return drawSeen(v);
    const soft = dark ? 'rgba(243,245,249,0.4)' : 'rgba(27,34,48,0.4)';

    const warm = !seen && heatNow(dark);
    if (warm) heat.draw(ctx, v, warm); else heat.forget();
    if (warm) flown.forget();
    else if (ways) flown.draw(ctx, v, { dark, dpr });
    else if (desk && !store.get().heard) drawLines(v, dark);

    // Range rings around you, labelled on the north side.
    const me = at(v, home.lat, home.lon), mpp = metresPerPx(cam.lat, cam.zoom);
    const reach = (Math.hypot(W, H) / 2) * mpp;
    ctx.save();
    ctx.strokeStyle = soft; ctx.lineWidth = 1; ctx.setLineDash([4, 6]);
    ctx.fillStyle = soft; ctx.font = SMALL_FONT; ctx.textAlign = 'center';
    for (const r of rings(Math.min(reach, c.radiusNm * NM), 5)) {
      ctx.beginPath(); ctx.arc(me.x, me.y, r / mpp, 0, 2 * Math.PI); ctx.stroke();
      ctx.fillText(ringLabel(r), me.x, me.y - r / mpp - 5);
    }
    ctx.restore();

    // Airports: runways as bars, the ones in use with their approach or departure line.
    for (const ap of c.airports()) drawAirport(v, ap, dark);

    // Where you look: a soft wedge from you.
    if (look) {
      const r = Math.min(W, H) * 0.22, a = (look.heading - 90) * RAD, h = Math.min(170, look.fov) / 2 * RAD;
      const g = ctx.createRadialGradient(me.x, me.y, 0, me.x, me.y, r);
      g.addColorStop(0, 'rgba(255,196,107,0.38)'); g.addColorStop(1, 'rgba(255,196,107,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.arc(me.x, me.y, r, a - h, a + h); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = AMBER; ctx.strokeStyle = dark ? '#0b0f18' : '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(me.x, me.y, 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();

    if (only) return flown.label(ctx, v); // a day in the past: no live planes

    // The selected plane's trail: where it has been. Before this page saw it, from what is on record.
    const sel = planes.get(selectedHex);
    if (desk && past.hex !== (selectedHex ?? null)) {
      const mine = past = { hex: selectedHex ?? null, points: [] };
      if (selectedHex) wayUntilNow(selectedHex).then((points) => { mine.points = points; c.redraw(); }, () => {});
    }
    if (sel?.trail?.points.length) {
      trailPts.length = 0;
      if (desk) drawPast(v, sel);
      for (const t of sel.trail.points) trailPts.push(at(v, t.lat, t.lon));
      trailPts.push(at(v, sel.now.lat, sel.now.lon));
      ctx.save();
      ctx.strokeStyle = AMBER; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.75; ctx.lineJoin = 'round';
      ctx.beginPath(); trailPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      ctx.restore();
    }

    const ends = desk && sel?.now ? drawWayOn(v, sel, ms, dark) : [];

    // Planes: icons turned to their track, moved between updates by dead reckoning.
    let fastest = 0;
    const size = phone ? 22 : 24, shown = [];
    for (const p of planes.values()) {
      if (!p.now) continue;
      live(p, ms);
      const q = at(v, p.now.lat, p.now.lon);
      if (q.x < -30 || q.y < -30 || q.x > W + 30 || q.y > H + 30) continue;
      q.p = p;
      shown.push(q);
      if (p.fix.known) fastest = Math.max(fastest, p.fix.gs / mpp);
    }
    pxPerSec = fastest;
    for (const q of shown) {
      const p = q.p, selected = p.hex === selectedHex, next = p.hex === nextHex;
      ctx.save();
      ctx.translate(q.x, q.y);
      ctx.rotate((p.fix.known ? p.fix.track : 0) * RAD);
      const k = (selected || p.hex === pointed ? size * 1.25 : size) / 24, ink = selected || next ? AMBER : dark ? INK : '#1b2230', halo = dark ? 'rgba(5,8,16,0.85)' : 'rgba(255,255,255,0.9)';
      ctx.scale(k, k); ctx.translate(-11.5, -12);
      if (desk && p.hidden) { // only its outline
        ctx.lineWidth = 3.4 / k; ctx.strokeStyle = halo; ctx.stroke(PLANE);
        ctx.fillStyle = halo; ctx.globalAlpha = 0.45; ctx.fill(PLANE); ctx.globalAlpha = 1;
        ctx.lineWidth = 1.3 / k; ctx.strokeStyle = ink === AMBER && !dark ? '#a8650a' : ink; // an amber line is lost on the light map
        ctx.stroke(PLANE);
      } else {
        ctx.fillStyle = ink; ctx.strokeStyle = halo; ctx.lineWidth = 1.6 / k;
        ctx.stroke(PLANE); ctx.fill(PLANE);
      }
      ctx.restore();
      hits.push({ hex: p.hex, x: q.x, y: q.y, r: phone ? 26 : 18 });
    }
    // Labels, airline and type in plain words: the selected and next first, then by distance from
    // the centre, none on top of another.
    const placed = [...ends];
    if (shown.length) c.bench?.aircraft?.();
    shown.sort((a, b) => rank(b) - rank(a) || Math.hypot(a.x - W / 2, a.y - H / 2) - Math.hypot(b.x - W / 2, b.y - H / 2));
    function rank(q) { return q.p.hex === selectedHex ? 3 : q.p.hex === pointed ? 2 : q.p.hex === nextHex ? 1 : 0; }
    const maxLabels = (phone ? 0.4 : 1) * (cam.zoom > 10 ? 60 : cam.zoom > 9 ? 30 : 16), bottom = H - (insets().bottom ?? 0);
    for (const q of shown) {
      if (placed.length >= maxLabels) break;
      const p = q.p, strong = rank(q) > 0;
      if (!p.name || q.y + 40 > bottom) continue;
      const w = p.name.length * (strong ? 8 : 6.6) + 16, h = strong ? 26 : 21, box = { x: q.x - w / 2, y: q.y + 14, w, h };
      if (placed.some((b) => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y)) continue;
      const drawn = drawLabel(ctx, q.x, q.y + 14, [p.name], { strong, accent: p.hex === selectedHex });
      placed.push(drawn);
      hits.push({ hex: p.hex, box: drawn });
    }
    if (warm) drawSpot(v, warm); else if (ways) flown.label(ctx, v);
  }

  // The heatmap asked for, once it is there: what heat-layer.js draws, and what it says of one square.
  function heatNow(dark) {
    const { flown: f, flownInfo, heard: h, heardInfo } = store.get(), light = dark ? 'dark' : 'light';
    const cells = h ? heardCells() : isHeat(f) ? flownCells() : null;
    if (!cells) return null;
    return h
      ? { key: `heard ${heardInfo.version} ${h.measure} ${dark}`, level: HEARD.level, cells, valuesOf: (by) => heardHeat(cells, by, h.measure), ...(h.measure === 'share' ? { colors: SHARE_COLORS[light], alpha: [0.55, 0.55] } : { colors: HEARD_COLORS[light], alpha: [0.25, dark ? 0.6 : 0.7] }), words: (c) => heardLines(c, h.measure) }
      : { key: `flown ${flownInfo.version} ${f.band} ${dark}`, level: FLOWN.level, cells, valuesOf: (by) => flownHeat(cells, by, f.band), colors: [...FLOWN_COLORS[light]].reverse(), alpha: [0.2, dark ? 0.65 : 0.85], words: (c) => flownLines(c, f.band) };
  }
  function drawSpot(v, { cells, level, words }) {
    const lines = spot && words(heat.under(v, cells, level, spot));
    if (!lines) return;
    const { w, h } = labelSize(ctx, lines, true);
    drawLabel(ctx, Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, spot.x)), spot.y + 18 + h > H - (insets().bottom ?? 0) ? spot.y - h - 12 : spot.y + 18, lines, { strong: true });
  }

  function drawPast(v, sel) {
    const start = sel.trail.times[0], points = past.points.filter((p) => p.t < start);
    if (!points.length) return;
    const first = sel.trail.points[0];
    ctx.save();
    ctx.strokeStyle = AMBER; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.75; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const p of points) { const q = at(v, p.lat, p.lon); if (p === points[0] || p.gap) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y); }
    if (start - points.at(-1).t < GAP_MS) { const q = at(v, first.lat, first.lon); ctx.lineTo(q.x, q.y); }
    ctx.stroke();
    ctx.restore();
  }

  // The way of one recorded pass: the map shows all of it and you, and goes back to where it was after.
  function showOne(one) {
    if (one === shownOne?.one && (!one || shownOne.fitted)) return;
    if (!one) {
      if (beforeOne) { Object.assign(cam, beforeOne); beforeOne = null; }
      shownOne = null;
      return;
    }
    beforeOne ??= { ...cam };
    fly = followHex = null;
    shownOne = { one, fitted: false };
    const box = store.get().flownInfo?.state === 'ok' && flown.box();
    if (!box) return;
    shownOne.fitted = true;
    const { top = 0, bottom = 0 } = insets(), x = worldX(home.lon, 0), y = worldY(home.lat, 0);
    const x0 = Math.min(box[0], x), x1 = Math.max(box[2], x), y0 = Math.min(box[1], y), y1 = Math.max(box[3], y);
    const middle = fromScreen({ lat: 0, lon: 0, zoom: 0, width: 0, height: 0 }, (x0 + x1) / 2 - worldX(0, 0), (y0 + y1) / 2 - worldY(0, 0));
    Object.assign(cam, middle, { zoom: Math.min(12, Math.log2(Math.min((W - 480) / (x1 - x0), (H - top - bottom - 120) / (y1 - y0)))) });
  }

  // --- your horizon on the ground ------------------------------------------------------------
  // The lines in map units (mercator.js at zoom 0), again only when the hills or your eye change.
  let lines = null, linesKey = null;
  function linesNow() {
    if (tracker.horizon.flat) return null; // without hills they would only be circles
    const key = `${tracker.horizonVersion} ${home.alt}`;
    if (key === linesKey) return lines;
    linesKey = key;
    const eye = home.alt - c.geoid.undulation(home.lat, home.lon), heights = lineHeights(eye);
    return (lines = sightLines(tracker.horizon, { blocked: c.blocked, eye, heights }).map((line, i) => ({
      height: heights[i], points: linePoints(home, line).map((p) => [worldX(p.lon, 0), worldY(p.lat, 0)]),
    })));
  }
  function drawLines(v, dark) {
    const all = linesNow();
    if (!all) return;
    const k = 2 ** v.zoom, x0 = W / 2 - worldX(v.lon, v.zoom), y0 = H / 2 + v.shift - worldY(v.lat, v.zoom);
    const taken = [...store.get().occupied], text = [];
    ctx.save();
    ctx.lineJoin = 'round';
    all.forEach(({ height, points }, n) => {
      const line = new Path2D(), xy = points.map(([x, y]) => [x * k + x0, y * k + y0]);
      xy.forEach(([x, y], i) => (i ? line.lineTo(x, y) : line.moveTo(x, y)));
      line.closePath();
      // Outside a line that height is behind the hills: each one further out a little darker.
      const out = new Path2D(line);
      out.rect(0, 0, W, H);
      ctx.fillStyle = dark ? 'rgba(2,5,14,0.2)' : `rgba(27,42,74,${0.08 + 0.025 * n})`;
      ctx.fill(out, 'evenodd');
      ctx.strokeStyle = dark ? 'rgba(140,175,235,0.6)' : 'rgba(43,77,143,0.65)'; ctx.lineWidth = 1.5;
      ctx.stroke(line);
      // Its height, where there is room on it: at two places well apart.
      let first = null;
      for (let i = 0; i < 72; i++) {
        const at = (Math.round(i * points.length * 0.382) + n * 90) % points.length, [x, y] = xy[at];
        if (x < 40 || y < 30 || x > W - 40 || y > H - (insets().bottom ?? 0) - 20) continue;
        const apart = Math.abs(at - (first ?? 0));
        if (first != null && Math.min(apart, points.length - apart) < points.length / 4) continue;
        const box = { x: x - 30, y: y - 12, w: 60, h: 24 };
        if (taken.some((b) => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y)) continue;
        taken.push(box); text.push([`${height} m`, x, y]);
        if (first != null) break;
        first = at;
      }
    });
    ctx.font = SMALL_FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = dark ? 'rgba(10,15,28,0.9)' : 'rgba(255,255,255,0.92)'; ctx.fillStyle = dark ? '#b9cdf2' : '#2b4d8f';
    for (const [t, x, y] of text) { ctx.strokeText(t, x, y); ctx.fillText(t, x, y); }
    ctx.restore();
  }

  // The chosen plane straight on (tracker.js ahead): dashed, and thick where you can see it well, with when
  // that begins and ends. Returns the labels' boxes.
  function drawWayOn(v, p, ms, dark) {
    const a = store.get().ahead;
    if (!a) return [];
    const since = (ms - a.at) / 1000, end = a.way.at(-1).t - since, f = {};
    const spot = (t) => { advance(p.now, t, f); return at(v, f.lat, f.lon); };
    const path = (from, to) => { const n = 24, q = new Path2D(); for (let i = 0; i <= n; i++) { const s = spot(from + ((to - from) * i) / n); if (i) q.lineTo(s.x, s.y); else q.moveTo(s.x, s.y); } return q; };
    if (end <= 0) return [];
    ctx.save();
    ctx.strokeStyle = dark ? 'rgba(243,245,249,0.75)' : 'rgba(27,34,48,0.75)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]);
    ctx.stroke(path(0, end));
    ctx.setLineDash([]);
    const boxes = [];
    const from = a.window && Math.max(0, a.window.start - since), to = a.window && a.window.end - since;
    if (a.window && to > 0) {
      ctx.lineCap = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = dark ? 'rgba(5,8,16,0.6)' : 'rgba(255,255,255,0.85)';
      const seen = path(from, to);
      ctx.stroke(seen); ctx.lineWidth = 4; ctx.strokeStyle = dark ? AMBER : '#e09a2b'; ctx.stroke(seen);
      ctx.fillStyle = ctx.strokeStyle;
      const bounds = { x0: 4, y0: 4, x1: W - 4, y1: H - (insets().bottom ?? 0) - 4 };
      const mark = (t, words) => {
        const q = spot(t);
        ctx.beginPath(); ctx.arc(q.x, q.y, 5, 0, 2 * Math.PI); ctx.fill();
        const box = placeLabel({ x: q.x, y: q.y, r: 10 }, labelSize(ctx, [words], false), [...store.get().occupied, ...boxes], bounds);
        if (box) boxes.push(drawLabel(ctx, box.x + box.w / 2, box.y, [words], { strong: false, accent: true }));
      };
      if (from > 0) mark(from, from < 30 ? 'well in sight soon' : `well in sight in ${countdown(from)}`);
      mark(to, to < 30 ? 'ends soon' : `ends in ${countdown(to)}`);
    }
    ctx.restore();
    return boxes;
  }

  // Where a plane was seen from (a place in the logbook): the map goes there, and back to where it
  // was once that is over. Nothing live is drawn meanwhile: it has nothing to do with that day.
  const ROUNDED_M = 100, AROUND_M = 700;
  function showSeen(at) {
    if (at === seen) return;
    fly = followHex = null;
    if (at) {
      before ??= { ...cam };
      Object.assign(cam, { lat: at.lat, lon: at.lon, zoom: zoomFor(AROUND_M, Math.min(W, H) / 2, at.lat) });
    } else if (before) { Object.assign(cam, before); before = null; }
    seen = at;
  }
  function drawSeen(v) {
    const p = at(v, seen.lat, seen.lon), r = ROUNDED_M / metresPerPx(seen.lat, cam.zoom);
    ctx.fillStyle = 'rgba(255,196,107,0.28)'; ctx.strokeStyle = AMBER; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    ctx.fillStyle = AMBER; ctx.strokeStyle = '#0b0f18'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    drawLabel(ctx, p.x, p.y + 14, [`Seen here · ${seen.when}`], { strong: true });
  }

  function drawAirport(v, ap, dark) {
    const ends = ap.runways ?? [];
    ctx.save();
    ctx.lineCap = 'round';
    for (const { a, b, inUse } of runwayStrips(ap)) {
      const p = at(v, a.lat, a.lon), q = at(v, b.lat, b.lon);
      ctx.strokeStyle = inUse ? AMBER : dark ? 'rgba(243,245,249,0.55)' : 'rgba(27,34,48,0.55)';
      ctx.lineWidth = Math.max(3, Math.min(8, 60 / metresPerPx(cam.lat, cam.zoom)));
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    // Extended centrelines of the runways in use: 18 km out for arrivals, 10 km for departures.
    ctx.setLineDash([6, 7]);
    ctx.lineWidth = 1.5;
    for (const [id, kind] of endsInUse(ap)) {
      const r = ends.find((x) => x.id === id);
      if (!r) continue;
      const landing = kind === 'landing';
      const from = landing ? along(r.lat, r.lon, r.hdg + 180, 18000) : along(r.lat, r.lon, r.hdg, 0);
      const to = landing ? r : along(r.lat, r.lon, r.hdg, 10000);
      const p = at(v, from.lat, from.lon), q = at(v, to.lat, to.lon);
      ctx.strokeStyle = landing ? 'rgba(255,196,107,0.8)' : dark ? 'rgba(159,180,214,0.8)' : 'rgba(60,80,120,0.7)';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    ctx.setLineDash([]);
    // The name, quietly, under the field.
    const field = airportMiddle(ap);
    if (field && cam.zoom > 8) {
      const mid = at(v, field.lat, field.lon);
      ctx.font = SMALL_FONT; ctx.textAlign = 'center';
      ctx.fillStyle = dark ? 'rgba(243,245,249,0.8)' : 'rgba(27,34,48,0.8)';
      ctx.fillText(ap.name, mid.x, mid.y + 24);
    }
    ctx.restore();
  }

  // --- input ---------------------------------------------------------------------------------
  function flyTo(to, ms = 700) {
    moved = true;
    if (still.matches) { Object.assign(cam, to); c.redraw(); return; }
    fly = { from: { ...cam }, to: { ...cam, ...to }, t0: performance.now(), ms };
    c.redraw();
  }
  const api = {
    draw,
    show(on) {
      container.hidden = !on;
      if (!on) return store.set({ mapNote: null, mapCredits: [] });
      if (map) { map.resize(); jump(); credits(); }
      if (basemap === 'failed') note(navigator.onLine ? 'The streets did not load: the planes are still live.' : 'Offline: no streets, just the planes.');
    },
    takeOver() { fly = followHex = null; },
    drag(dx, dy) {
      moved = true;
      const v = view(), p = fromScreen(v, W / 2 - dx, H / 2 - dy);
      cam.lat = p.lat; cam.lon = p.lon;
      c.redraw();
    },
    step(right, up) { fly = null; api.drag(-right * 80, up * 80); },
    zoom(factor, point) { // > 1 zooms out
      fly = null; moved = true;
      const v = { ...view(), lat: cam.lat, lon: cam.lon };
      const pt = point ?? { x: W / 2, y: H / 2 + v.shift };
      const z = zoomAbout(v, 1 / factor, pt.x, pt.y - v.shift);
      if (followHex) { cam.zoom = z.zoom; } else Object.assign(cam, { lat: z.lat, lon: z.lon, zoom: z.zoom });
      c.redraw();
    },
    // The plane at a point: its name, else the nearest icon within reach.
    at(x, y) {
      if (seen) return;
      const named = hits.find((h) => h.box && x >= h.box.x && x <= h.box.x + h.box.w && y >= h.box.y && y <= h.box.y + h.box.h);
      if (named) return named.hex;
      let best, d0 = Infinity;
      for (const h of hits) { if (h.box) continue; const d = Math.hypot(x - h.x, y - h.y); if (d <= h.r && d < d0) { best = h.hex; d0 = d; } }
      return best;
    },
    tap(x, y) {
      if (seen) return;
      const hex = api.at(x, y);
      if (store.get().flown) flown.pin(view(), hex ? -1e6 : x, y);
      c.onSelect(hex);
    },
    // The mouse over the ways planes took; null: it is on a plane, or gone.
    hover(p) {
      if (seen) return false;
      const { flown: f, heard } = store.get();
      if (heard || isHeat(f)) { spot = p ?? null; c.redraw(); return false; }
      spot = null;
      return !!f && flown.point(view(), p ?? null);
    },
    recentre() { followHex = null; flyTo({ lat: home.lat, lon: home.lon, zoom: homeZoom() }); moved = false; },
    follow(hex) { followHex = hex; fly = null; const p = planes.get(hex); if (p?.now) flyTo({ lat: p.now.lat, lon: p.now.lon }, 600); },
    unfollow() { followHex = null; },
    lookAt(hex) { followHex = null; const p = planes.get(hex); if (p?.now) flyTo({ lat: p.now.lat, lon: p.now.lon }); },
    inSight(hex) {
      const p = planes.get(hex);
      if (!p?.now) return false;
      const q = at(view(), p.now.lat, p.now.lon);
      const { top = 0, bottom = 0, right = 0 } = insets();
      return q.x > 30 && q.y > top + 30 && q.x < W - right - 30 && q.y < H - bottom - 30;
    },
    centre: () => ({ lat: cam.lat, lon: cam.lon }), // where the pin is while choosing a place
    moving: () => !!fly,
    busy: () => !!fly,
    pxPerS: () => pxPerSec,
    dispose() { map?.remove(); map = null; store.set({ mapNote: null, mapCredits: [], mapOff: false }); },
  };
  return api;
}
