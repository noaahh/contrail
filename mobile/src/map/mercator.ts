// Map view helpers for the phone: core/mercator.js with Frame insets, kept as worklets for the
// plain map's UI-thread gestures. The middle of a view is what the chrome and sheet leave free.
import {
  fromScreen as fromView, metresPerPx, midY, ringLabel, rings, toScreen as toView,
  worldX, worldY, zoomAbout as zoomView, zoomFor, ZOOM_MAX, ZOOM_MIN,
} from '@core/mercator.js';

export type MapView = { lat: number; lon: number; zoom: number };
export type Frame = { width: number; height: number; top: number; bottom: number };
export { metresPerPx as metresPerPt, ringLabel, rings, zoomFor, ZOOM_MAX, ZOOM_MIN };

export function toScreen(v: MapView, f: Frame, lat: number, lon: number): { x: number; y: number } {
  'worklet';
  return toView({ ...v, ...f }, lat, lon) as { x: number; y: number };
}
export function fromScreen(v: MapView, f: Frame, x: number, y: number): { lat: number; lon: number } {
  'worklet';
  return fromView({ ...v, ...f }, x, y) as { lat: number; lon: number };
}
// The finger at (x, y) moved by (dx, dy), then a pinch by a factor about the same point.
export function pan(v: MapView, f: Frame, dx: number, dy: number): MapView {
  'worklet';
  return { ...v, ...fromScreen(v, f, f.width / 2 - dx, midY(f) - dy) };
}
export function zoomAbout(v: MapView, f: Frame, factor: number, x: number, y: number): MapView {
  'worklet';
  const { lat, lon, zoom } = zoomView({ ...v, ...f }, factor, x, y) as MapView;
  return { lat, lon, zoom };
}
// The view that shows both points, `pad` inside what is free, never closer than `most`.
export function fitBoth(a: { lat: number; lon: number }, b: { lat: number; lon: number }, f: Frame, pad: number, most: number): MapView {
  'worklet';
  const w = Math.max(40, f.width - 2 * pad), h = Math.max(40, f.height - f.top - f.bottom - 2 * pad);
  const dx = Math.abs(worldX(a.lon, 0) - worldX(b.lon, 0)), dy = Math.abs(worldY(a.lat, 0) - worldY(b.lat, 0));
  const zoom = Math.max(ZOOM_MIN, Math.min(most, Math.log2(w / Math.max(dx, 1e-9)), Math.log2(h / Math.max(dy, 1e-9))));
  const p = toScreen({ ...a, zoom }, f, b.lat, b.lon);
  return { zoom, ...fromScreen({ ...a, zoom }, f, (f.width / 2 + p.x) / 2, (midY(f) + p.y) / 2) };
}
// MapLibre counts from the middle of the whole screen: there and back.
export const outward = (v: MapView, f: Frame): MapView => ({ ...v, ...fromScreen(v, f, f.width / 2, f.height / 2) });
export const inward = (v: MapView, f: Frame): MapView => ({ ...v, ...fromScreen(v, { ...f, top: 0, bottom: 0 }, f.width / 2, midY(f)) });
