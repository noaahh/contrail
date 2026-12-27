import { along } from '@core/geo.js';
import { cities, type Route } from '../passes/words';
import type { MapPlane } from '../engine/engine';
import { metresPerPt, ringLabel, rings, toScreen, type Frame, type MapView } from './mercator';

// What lies over the streets, in plain data: lines, areas, dots, planes and words at their places.
// Built once here and drawn twice: by MapLibre as style layers (layers.ts), and by Skia on a plain
// ground where MapLibre is not part of the app or the streets are switched off (PlainMap.tsx).
type LonLat = [number, number];
export type Rgba = [number, number, number, number]; // 0 to 1
export type Line = { pts: LonLat[]; color: Rgba; width: number; dash?: boolean };
export type Area = { pts: LonLat[]; color: Rgba };
export type Dot = { lat: number; lon: number; r: number; fill: Rgba; rim: Rgba; rimWidth: number };
export type Mark = { id: string; lat: number; lon: number; track: number; tone: 'amber' | 'light' | 'dark'; size: number; alpha: number };
export type Word = { lat: number; lon: number; text: string; dy: number; color: Rgba; pill: boolean }; // dy: points below the place
export type Overlay = { areas: Area[]; lines: Line[]; dots: Dot[]; planes: Mark[]; words: Word[] };

const AMBER = (a: number): Rgba => [1, 0.769, 0.42, a], NONE: Rgba = [0, 0, 0, 0];
export const ink = (dark: boolean, a: number): Rgba => (dark ? [0.953, 0.961, 0.976, a] : [0.106, 0.133, 0.188, a]);
const rim = (dark: boolean): Rgba => (dark ? [0.043, 0.059, 0.094, 1] : [1, 1, 1, 1]);

const circle = (c: { lat: number; lon: number }, m: number): LonLat[] => Array.from({ length: 73 }, (_, i) => { const p = along(c.lat, c.lon, i * 5, m); return [p.lon, p.lat]; });

export type MapState = {
  me: { lat: number; lon: number; kind: 'home' | 'here' | 'picked' }; home: { lat: number; lon: number };
  device: { lat: number; lon: number; accuracy: number } | null; // when it is somewhere else than `me`
  radiusM: number; look: { heading: number; fov: number } | null; // across
  airports: any[]; planes: MapPlane[]; chosen: string | null; next: string | null; dark: boolean; dim: boolean;
};
export function liveOverlay(s: MapState, v: MapView, f: Frame): Overlay {
  const o: Overlay = { areas: [], lines: [], dots: [], planes: [], words: [] }, { me, dark } = s, mpp = metresPerPt(v.lat, v.zoom);
  // Rings around you as far as the picture and the watch go, named on the north side.
  const reach = Math.min((Math.hypot(f.width, f.height) / 2) * mpp, s.radiusM);
  for (const r of rings(reach, 4)) {
    o.lines.push({ pts: circle(me, r), color: ink(dark, 0.32), width: 1 });
    o.words.push({ ...along(me.lat, me.lon, 0, r), text: ringLabel(r), dy: -13, color: ink(dark, 0.8), pill: false });
  }
  if (s.look) {
    const r = Math.min(f.width, f.height) * 0.22 * mpp, half = Math.min(170, s.look.fov) / 2;
    o.areas.push({ color: AMBER(0.24), pts: [[me.lon, me.lat], ...Array.from({ length: 13 }, (_, i): LonLat => { const p = along(me.lat, me.lon, s.look!.heading - half + (i * half) / 6, r); return [p.lon, p.lat]; }), [me.lon, me.lat]] });
  }
  const { planes, words } = arrange(s, v, f), names = s.airports.flatMap((a) => airport(o, a, v, dark));
  // Runways without a name where a plane or its name is.
  o.words.push(...names.filter((w) => { const p = toScreen(v, f, w.lat, w.lon); return ![...planes, ...words].some((q) => { const z = toScreen(v, f, q.lat, q.lon); return Math.abs(z.x - p.x) < 60 && Math.abs(z.y + 12 - p.y - w.dy) < 26; }); }));

  if (s.device) {
    o.areas.push({ pts: circle(s.device, s.device.accuracy), color: ink(dark, 0.1) });
    o.dots.push({ lat: s.device.lat, lon: s.device.lon, r: 5, fill: NONE, rim: [1, 1, 1, 1], rimWidth: 2 });
  }
  if (me.kind !== 'home') {
    o.dots.push({ ...s.home, r: 4, fill: rim(!dark), rim: rim(dark), rimWidth: 1.5 });
    o.words.push({ ...s.home, text: 'Home', dy: 14, color: ink(dark, 0.9), pill: false });
  }
  o.dots.push({ lat: me.lat, lon: me.lon, r: 5, fill: AMBER(1), rim: rim(dark), rimWidth: 2 });
  // Where they have been, fading away behind them.
  for (const p of s.planes) {
    if (!planes.some((x) => x.id === p.id)) continue;
    const mine = p.id === s.chosen, n = p.trail.length - 1;
    for (let i = 0; i < n; i++) o.lines.push({ pts: [p.trail[i], p.trail[i + 1]], color: mine ? AMBER(0.8 * (1 - (i / n) * 0.8)) : ink(dark, 0.45 * (1 - (i / n) * 0.8)), width: mine ? 2.5 : 1.5 });
    if (mine) o.dots.push({ lat: p.lat, lon: p.lon, r: 16, fill: NONE, rim: AMBER(1), rimWidth: 2 });
  }
  o.planes = planes; o.words.push(...words);
  return o;
}

function airport(o: Overlay, a: any, v: MapView, dark: boolean): Word[] {
  const ends: any[] = a.runways ?? [], used = new Map<string, string>(), done = new Set<string>();
  for (const kind of ['landing', 'departing']) for (const { id } of a[kind] ?? []) used.set(id, kind);
  if (!ends.length) return [];
  for (const e of ends) {
    if (done.has(e.id)) continue;
    // The other end faces the opposite way, and is the nearest that does.
    const b = ends.filter((x) => x !== e && Math.abs(((x.hdg - e.hdg + 540) % 360) - 180) > 170).sort((x, y) => Math.hypot(x.lat - e.lat, x.lon - e.lon) - Math.hypot(y.lat - e.lat, y.lon - e.lon))[0] ?? { id: '', ...along(e.lat, e.lon, e.hdg, 2500) };
    done.add(e.id); done.add(b.id);
    o.lines.push({ pts: [[e.lon, e.lat], [b.lon, b.lat]], color: used.has(e.id) || used.has(b.id) ? AMBER(1) : ink(dark, 0.6), width: Math.max(3, Math.min(8, 60 / metresPerPt(v.lat, v.zoom))) });
  }
  return v.zoom > 8 ? [{ ...middle(a)!, text: codeOf(a), dy: 14, color: ink(dark, 0.85), pill: false }] : [];
}
export const middle = (a: any): { lat: number; lon: number } | null => {
  const r: any[] = a.runways ?? [], sum = (k: 'lat' | 'lon') => r.reduce((s, x) => s + x[k], 0) / r.length;
  return r.length ? { lat: sum('lat'), lon: sum('lon') } : null;
};
export const codeOf = (a: any): string => a.iata ?? a.icao ?? a.name;
// "Zurich · LSZH" and "Wind from 230° at 12 kt · landing on 14", for a tap on an airport.
export function airportWords(a: any): { title: string; line: string } {
  const m = a.metar, on = (k: string) => (a[k] ?? []).map((r: any) => r.id).join(' and ');
  const wind = !m || m.wspd == null ? 'No weather report' : m.wspd < 1 ? 'Calm' : `Wind ${typeof m.wdir === 'number' ? `from ${m.wdir}°` : 'variable'} at ${m.wspd} kt`;
  return { title: a.name && codeOf(a) !== a.name ? `${a.name} · ${codeOf(a)}` : codeOf(a), line: [wind, on('landing') && `landing on ${on('landing')}`, on('departing') && `departing from ${on('departing')}`].filter(Boolean).join(' · ') };
}

// Which planes and names there is room for: the chosen one, the next to come over, then by how
// close to the middle, and by id where that is the same, so nothing flickers.
const NEAR_PT = 18;
export function arrange(s: Pick<MapState, 'planes' | 'chosen' | 'next' | 'dark' | 'dim'>, v: MapView, f: Frame): { planes: Mark[]; words: Word[] } {
  const rank = (p: MapPlane) => (p.id === s.chosen ? 0 : p.id === s.next ? 1 : 2), top = Math.max(0, f.top), low = f.height - f.bottom, cx = f.width / 2, cy = (top + low) / 2;
  const all = s.planes.map((p) => ({ p, ...toScreen(v, f, p.lat, p.lon) })).filter((q) => q.x > -30 && q.x < f.width + 30 && q.y > -30 && q.y < f.height + 30)
    .sort((a, b) => rank(a.p) - rank(b.p) || Math.round(Math.hypot(a.x - cx, a.y - cy) / 20) - Math.round(Math.hypot(b.x - cx, b.y - cy) / 20) || (a.p.id < b.p.id ? -1 : 1));
  const shown: typeof all = [];
  for (const q of all) if (rank(q.p) < 2 || v.zoom > 9.5 || !shown.some((z) => Math.hypot(z.x - q.x, z.y - q.y) < NEAR_PT)) shown.push(q);
  // The credits have the 36 points above the sheet.
  const boxes: { x: number; y: number; w: number; h: number }[] = [], words: Word[] = [], most = v.zoom <= 9 ? 6 : v.zoom <= 10 ? 12 : 24;
  for (const q of shown) {
    if (words.length >= most) break;
    const w = q.p.name.length * 6.8 + 16, b = { x: q.x - w / 2, y: q.y + 14, w, h: 26 };
    if (!q.p.name || b.y < top || b.y + b.h > low - 36 || b.x < 2 || b.x + w > f.width - 2) continue;
    if (boxes.some((c) => b.x < c.x + c.w && b.x + b.w > c.x && b.y < c.y + c.h && b.y + b.h > c.y) || (q.p.id !== s.chosen && shown.some((z) => z !== q && z.x > b.x - 9 && z.x < b.x + w + 9 && z.y > b.y - 9 && z.y < b.y + 35))) continue;
    boxes.push(b); words.push({ lat: q.p.lat, lon: q.p.lon, text: q.p.name, dy: q.p.id === s.chosen ? 32 : 27, color: q.p.id === s.chosen || q.p.id === s.next ? AMBER(1) : ink(true, 1), pill: true });
  }
  return { words, planes: shown.map(({ p }) => ({ id: p.id, lat: p.lat, lon: p.lon, track: p.track, tone: p.id === s.chosen ? 'amber' : s.dark ? 'light' : 'dark', size: 18, alpha: (s.chosen && p.id !== s.chosen ? 0.6 : 1) * (s.dim ? 0.5 : 1) })) };
}
// The planes under a finger, the closest first. More than one: only where they lie on each other.
export function under(planes: MapPlane[], v: MapView, f: Frame, x: number, y: number): MapPlane[] {
  const near = planes.map((p) => { const q = toScreen(v, f, p.lat, p.lon); return { p, x: q.x, y: q.y, d: Math.hypot(q.x - x, q.y - y) }; }).filter((q) => q.d <= 26).sort((a, b) => a.d - b.d);
  return near.filter((q) => Math.hypot(q.x - near[0].x, q.y - near[0].y) < NEAR_PT).map((q) => q.p);
}
export const planeLine = (p: Route & { name: string }) => [p.name, cities(p)].filter(Boolean).join(' · ');

// A place from the logbook: a pin, the 100 m it was rounded to, and nothing of today.
export function seenOverlay(at: { lat: number; lon: number }, when: string): Overlay {
  return {
    areas: [{ pts: circle(at, 100), color: AMBER(0.28) }], lines: [{ pts: circle(at, 100), color: AMBER(1), width: 1.5 }], planes: [],
    dots: [{ ...at, r: 6, fill: AMBER(1), rim: rim(true), rimWidth: 2 }], words: [{ ...at, text: `Seen here · ${when}`, dy: 26, color: ink(true, 1), pill: true }],
  };
}
