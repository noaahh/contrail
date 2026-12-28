import type { Overlay, Rgba } from './overlay';

// The overlay as GeoJSON and MapLibre style layers. Everything that varies is in the features, so
// the layers stay as they are while the planes move. Checked against the style spec in map.test.ts.
const css = ([r, g, b, a]: Rgba) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${Math.round(a * 1000) / 1000})`;
type Feature = { type: 'Feature'; id?: string; properties: Record<string, unknown>; geometry: any };
const point = (p: { lat: number; lon: number }) => ({ type: 'Point', coordinates: [p.lon, p.lat] });
const all = (features: Feature[]) => ({ type: 'FeatureCollection' as const, features });
export function featuresOf(o: Overlay) {
  return {
    areas: all(o.areas.map((a) => ({ type: 'Feature', properties: { color: css(a.color) }, geometry: { type: 'Polygon', coordinates: [a.pts] } }))),
    lines: all(o.lines.map((l) => ({ type: 'Feature', properties: { color: css(l.color), width: l.width }, geometry: { type: 'LineString', coordinates: l.pts } }))),
    dots: all(o.dots.map((d) => ({ type: 'Feature', properties: { r: d.r, fill: css(d.fill), rim: css(d.rim), rimWidth: d.rimWidth }, geometry: point(d) }))),
    planes: all(o.planes.map((p) => ({ type: 'Feature', properties: { icon: `plane-${p.tone}`, track: p.track, size: p.size / 24, alpha: p.alpha }, geometry: point(p) }))),
    words: all(o.words.map((w) => ({ type: 'Feature', properties: { text: w.text, color: css(w.color), halo: w.pill ? 'rgba(10,14,24,0.92)' : 'rgba(0,0,0,0)', haloWidth: w.pill ? 2 : 0, at: [0, w.dy / 13] }, geometry: point(w) }))),
  };
}
// Planes move four times a second, rings and streets' names do not: what is the same stays the same
// object, so the map is not given it again.
export function unchanged<T extends object>(was: T | null, now: T): T {
  if (!was) return now;
  for (const k of Object.keys(now) as (keyof T)[]) if (JSON.stringify(was[k]) === JSON.stringify(now[k])) now[k] = was[k];
  return now;
}
export type SourceId = keyof ReturnType<typeof featuresOf>;
export const SOURCES: SourceId[] = ['areas', 'lines', 'dots', 'planes', 'words'];

// fonts: the basemap's own, whose glyphs its server is known to have.
export function layersFor(fonts: string[]): { id: string; source: SourceId; type: string; layout?: any; paint?: any }[] {
  const get = (k: string) => ['get', k];
  return [
    { id: 'areas', source: 'areas', type: 'fill', paint: { 'fill-color': get('color'), 'fill-antialias': true } },
    { id: 'lines', source: 'lines', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': get('color'), 'line-width': get('width') } },
    { id: 'dots', source: 'dots', type: 'circle', paint: { 'circle-radius': get('r'), 'circle-color': get('fill'), 'circle-stroke-color': get('rim'), 'circle-stroke-width': get('rimWidth') } },
    { id: 'planes', source: 'planes', type: 'symbol', layout: { 'icon-image': get('icon'), 'icon-size': get('size'), 'icon-rotate': get('track'), 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true }, paint: { 'icon-opacity': get('alpha') } },
    { id: 'words', source: 'words', type: 'symbol', layout: { 'text-field': get('text'), 'text-font': fonts, 'text-size': 13, 'text-offset': get('at'), 'text-allow-overlap': true, 'text-ignore-placement': true, 'text-max-width': 40 }, paint: { 'text-color': get('color'), 'text-halo-color': get('halo'), 'text-halo-width': get('haloWidth') } },
  ];
}
