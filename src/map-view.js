// The map: a plain top-down view around home, north up, like a flight tracker. The streets are an
// OpenStreetMap basemap drawn by MapLibre as a passive background (it never takes input; this
// module owns the camera and moves it with jumpTo). Planes, airports, rings and you are drawn on
// the scene's 2D canvas on top, the same way whether the basemap loaded or not: offline, or when
// tiles or WebGL fail, the map is that overlay on a plain background with a note.
// Loaded the first time the map is opened, MapLibre after that, so the sky does not pay for it.
import { along } from '../core/geo.js';
import { fromScreen, metresPerPx, rings, ringLabel, toScreen, zoomAbout, zoomFor } from '../core/mercator.js';
import { AMBER, INK, SMALL_FONT, drawLabel } from './sky-draw.js';
import { store } from './store.js';

const RAD = Math.PI / 180, NM = 1852;
const PLANE = new Path2D('M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z');
const BG = { day: '#dfe3ea', golden: '#d9dbe0', dusk: '#1d2433', night: '#141a26' };

// ctx: { container, canvas, home, radiusNm, phone, still, planes, live, size, redraw, get, onSelect }
export function createMapView(c) {
  const { container, canvas, home, phone, still, planes } = c;
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0;
  const homeZoom = () => {
    const { top = 0, bottom = 0 } = c.get().insets;
    return zoomFor(Math.min(30000, c.radiusNm * NM), Math.max(120, Math.min(W, H - top - bottom) / 2 - 24), home.lat);
  };
  // The camera: centre and zoom (MapLibre's 512 px units). Starts on you.
  const cam = { lat: home.lat, lon: home.lon, zoom: 9 };
  let started = false, seen = null, before = null, followHex = null, fly = null, off = false, pxPerSec = 0, hits = [];
  let map = null, maplibre = null, style = null, basemap = 'none'; // 'none' | 'loading' | 'ok' | 'failed'

  function view() {
    const { top = 0, bottom = 0 } = c.get().insets;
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
    const { mapStyle, phase } = c.get();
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
    if (!started) { started = true; cam.zoom = homeZoom(); show(c.get().seenAt); startBasemap(); }
    show(c.get().seenAt);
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
      if (p?.now) { c.live(p, ms); cam.lat = p.now.lat; cam.lon = p.now.lon; } else followHex = null;
    }
    jump();
    setOff();
    const { selectedHex, nextHex, phase, airports, view: look } = c.get(), dark = phase === 'dusk' || phase === 'night';
    hits = [];
    pxPerSec = 0;
    const v = view();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (basemap !== 'ok') { ctx.fillStyle = BG[phase] ?? BG.night; ctx.fillRect(0, 0, W, H); }
    if (seen) return drawSeen(v);
    const soft = dark ? 'rgba(243,245,249,0.4)' : 'rgba(27,34,48,0.4)';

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
    for (const ap of airports ?? []) drawAirport(v, ap, dark);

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

    // The selected plane's trail: where it has been.
    const sel = planes.get(selectedHex);
    if (sel?.trail?.points.length) {
      trailPts.length = 0;
      for (const t of sel.trail.points) trailPts.push(at(v, t.lat, t.lon));
      trailPts.push(at(v, sel.now.lat, sel.now.lon));
      ctx.save();
      ctx.strokeStyle = AMBER; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.75; ctx.lineJoin = 'round';
      ctx.beginPath(); trailPts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
      ctx.restore();
    }

    // Planes: icons turned to their track, moved between updates by dead reckoning.
    let fastest = 0;
    const size = phone ? 22 : 24, shown = [];
    for (const p of planes.values()) {
      if (!p.now) continue;
      c.live(p, ms);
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
      const k = (selected ? size * 1.25 : size) / 24;
      ctx.scale(k, k); ctx.translate(-11.5, -12);
      ctx.fillStyle = selected || next ? AMBER : dark ? INK : '#1b2230';
      ctx.strokeStyle = dark ? 'rgba(5,8,16,0.85)' : 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.6 / k;
      ctx.stroke(PLANE); ctx.fill(PLANE);
      ctx.restore();
      hits.push({ hex: p.hex, x: q.x, y: q.y, r: phone ? 26 : 18 });
    }
    // Labels, airline and type in plain words: the selected and next first, then by distance from
    // the centre, none on top of another.
    const placed = [];
    shown.sort((a, b) => rank(b) - rank(a) || Math.hypot(a.x - W / 2, a.y - H / 2) - Math.hypot(b.x - W / 2, b.y - H / 2));
    function rank(q) { return q.p.hex === selectedHex ? 2 : q.p.hex === nextHex ? 1 : 0; }
    const maxLabels = (phone ? 0.4 : 1) * (cam.zoom > 10 ? 60 : cam.zoom > 9 ? 30 : 16), bottom = H - (c.get().insets.bottom ?? 0);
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
  }

  // Where a plane was seen from (a place in the logbook): the map goes there, and back to where it
  // was once that is over. Nothing live is drawn meanwhile: it has nothing to do with that day.
  const ROUNDED_M = 100, AROUND_M = 700;
  function show(at) {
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
    const ends = ap.runways ?? [], used = new Map();
    for (const kind of ['landing', 'departing']) for (const { id } of ap[kind] ?? []) used.set(id, kind);
    const done = new Set();
    ctx.save();
    ctx.lineCap = 'round';
    for (const a of ends) {
      if (done.has(a.id)) continue;
      // The other end: the one facing the opposite way, nearest.
      const b = ends.filter((x) => x !== a && Math.abs(((x.hdg - a.hdg + 540) % 360) - 180) > 170)
        .sort((x, y) => Math.hypot(x.lat - a.lat, x.lon - a.lon) - Math.hypot(y.lat - a.lat, y.lon - a.lon))[0];
      if (b) done.add(b.id);
      done.add(a.id);
      const p = at(v, a.lat, a.lon), q = b ? at(v, b.lat, b.lon) : at(v, ...Object.values(along(a.lat, a.lon, a.hdg, 2500)));
      const inUse = used.has(a.id) || (b && used.has(b.id));
      ctx.strokeStyle = inUse ? AMBER : dark ? 'rgba(243,245,249,0.55)' : 'rgba(27,34,48,0.55)';
      ctx.lineWidth = Math.max(3, Math.min(8, 60 / metresPerPx(cam.lat, cam.zoom)));
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    // Extended centrelines of the runways in use: 18 km out for arrivals, 10 km for departures.
    ctx.setLineDash([6, 7]);
    ctx.lineWidth = 1.5;
    for (const [id, kind] of used) {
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
    const mid = ends.length ? at(v, ends.reduce((s, x) => s + x.lat, 0) / ends.length, ends.reduce((s, x) => s + x.lon, 0) / ends.length) : null;
    if (mid && cam.zoom > 8) {
      ctx.font = SMALL_FONT; ctx.textAlign = 'center';
      ctx.fillStyle = dark ? 'rgba(243,245,249,0.8)' : 'rgba(27,34,48,0.8)';
      ctx.fillText(ap.name, mid.x, mid.y + 24);
    }
    ctx.restore();
  }

  // --- input ---------------------------------------------------------------------------------
  function flyTo(to, ms = 700) {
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
    takeOver() { fly = null; followHex = null; },
    pan(dx, dy) {
      const v = view(), p = fromScreen(v, W / 2 - dx, H / 2 - dy);
      cam.lat = p.lat; cam.lon = p.lon;
      c.redraw();
    },
    zoom(factor, point) {
      fly = null;
      const v = { ...view(), lat: cam.lat, lon: cam.lon };
      const pt = point ?? { x: W / 2, y: H / 2 + v.shift };
      const z = zoomAbout(v, factor, pt.x, pt.y - v.shift);
      if (followHex) { cam.zoom = z.zoom; } else Object.assign(cam, { lat: z.lat, lon: z.lon, zoom: z.zoom });
      c.redraw();
    },
    tap(x, y) {
      if (seen) return;
      for (const h of hits) if (h.box && x >= h.box.x && x <= h.box.x + h.box.w && y >= h.box.y && y <= h.box.y + h.box.h) return c.onSelect(h.hex);
      let best = null, d0 = Infinity;
      for (const h of hits) { if (h.box) continue; const d = Math.hypot(x - h.x, y - h.y); if (d <= h.r && d < d0) { best = h.hex; d0 = d; } }
      c.onSelect(best ?? undefined);
    },
    recentre() { followHex = null; flyTo({ lat: home.lat, lon: home.lon, zoom: homeZoom() }); },
    follow(hex) { followHex = hex; fly = null; const p = planes.get(hex); if (p?.now) flyTo({ lat: p.now.lat, lon: p.now.lon }, 600); },
    unfollow() { followHex = null; },
    lookAt(hex) { followHex = null; const p = planes.get(hex); if (p?.now) flyTo({ lat: p.now.lat, lon: p.now.lon }); },
    inSight(hex) {
      const p = planes.get(hex);
      if (!p?.now) return false;
      const q = at(view(), p.now.lat, p.now.lon);
      return q.x > 30 && q.y > 30 && q.x < W - 30 && q.y < H - 30;
    },
    centre: () => ({ lat: cam.lat, lon: cam.lon }), // where the pin is while choosing a place
    busy: () => !!fly,
    pxPerS: () => pxPerSec,
    dispose() { map?.remove(); map = null; store.set({ mapNote: null, mapCredits: [], mapOff: false }); },
  };
  return api;
}
