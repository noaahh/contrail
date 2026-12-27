import { Canvas, createPicture, PaintStyle, Picture, Skia, StrokeCap, StrokeJoin, useFont } from '@shopify/react-native-skia';
import { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, useExclusiveGestures, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import { useAnimatedReaction, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { coast } from '../sky/camera';
import { planePath } from '../sky/paint';
import type { CanvasProps } from './Canvas';
import { pan, toScreen, zoomAbout, type MapView } from './mercator';

// The map without streets: the same overlay on a plain ground, for a server without a map style and
// for an app without MapLibre in it. Gestures and drawing stay on the UI thread.
const FLY_MS = 350, TONES = { amber: [1, 0.769, 0.42], light: [0.953, 0.961, 0.976], dark: [0.106, 0.133, 0.188] } as const;
const rgba = (c: readonly number[], a = 1) => { 'worklet'; return Float32Array.of(c[0], c[1], c[2], c.length > 3 ? c[3] * a : a); };

export function PlainMap({ ref, ground, start, frame, overlay, still, quiet, onView, onTap }: CanvasProps) {
  const view = useSharedValue<MapView>(start), shown = useSharedValue(overlay), f = useSharedValue(frame), hand = useSharedValue(false);
  const speed = useSharedValue<{ vx: number; vy: number; t0: number } | null>(null), fly = useSharedValue<{ from: MapView; to: MapView; t0: number } | null>(null);
  useEffect(() => { shown.value = overlay; }, [overlay]);
  useEffect(() => { f.value = frame; }, [frame.top, frame.bottom, frame.width, frame.height]);
  useImperativeHandle(ref, () => ({ fly(to) { speed.value = null; if (still) { view.value = to; return; } hand.value = false; fly.value = { from: view.value, to, t0: -1 }; } }), [still]);
  const say = useRef({ onView, onTap });
  say.current = { onView, onTap };
  const { sayView, sayTap } = useMemo(() => ({ sayView: (v: MapView, h: boolean) => say.current.onView(v, h), sayTap: (x: number, y: number) => say.current.onTap(x, y) }), []);
  useAnimatedReaction(() => view.value, (v) => { scheduleOnRN(sayView, v, hand.value); });

  useFrameCallback((i) => {
    'worklet';
    const now = i.timestamp, dt = i.timeSincePreviousFrame ?? 16;
    if (fly.value) {
      if (fly.value.t0 < 0) fly.value = { ...fly.value, t0: now };
      const { from, to, t0 } = fly.value, k = Math.min(1, (now - t0) / FLY_MS), e = 1 - (1 - k) ** 3;
      view.value = { lat: from.lat + (to.lat - from.lat) * e, lon: from.lon + (to.lon - from.lon) * e, zoom: from.zoom + (to.zoom - from.zoom) * e };
      if (k >= 1) fly.value = null;
    } else if (speed.value) {
      if (speed.value.t0 < 0) speed.value = { ...speed.value, t0: now };
      const { vx, vy, t0 } = speed.value, v = Math.hypot(vx, vy), k = coast(v, now - t0) / (v || 1);
      if (!k) speed.value = null; else view.value = pan(view.value, f.value, (vx * k * dt) / 1000, (vy * k * dt) / 1000);
    }
  });
  const take = () => { 'worklet'; hand.value = true; speed.value = null; fly.value = null; };
  const move = usePanGesture({
    minDistance: 6, enabled: !quiet,
    onBegin: () => { 'worklet'; speed.value = null; },
    onActivate: take,
    onUpdate: (e) => { 'worklet'; view.value = pan(view.value, f.value, e.changeX, e.changeY); },
    onDeactivate: (e) => { 'worklet'; if (!still && Math.hypot(e.velocityX, e.velocityY) > 40) speed.value = { vx: e.velocityX, vy: e.velocityY, t0: -1 }; },
  });
  const pinch = usePinchGesture({ enabled: !quiet, onActivate: take, onUpdate: (e) => { 'worklet'; view.value = zoomAbout(view.value, f.value, e.scaleChange, e.focalX, e.focalY); } });
  const step = (by: number, x: number, y: number) => { 'worklet'; take(); fly.value = { from: view.value, to: zoomAbout(view.value, f.value, by, x, y), t0: -1 }; };
  const twice = useTapGesture({ enabled: !quiet, numberOfTaps: 2, maxDelay: 250, onActivate: (e) => { 'worklet'; step(2, e.x, e.y); } });
  const out = useTapGesture({ enabled: !quiet, minPointers: 2, onActivate: (e) => { 'worklet'; step(0.5, e.x, e.y); } });
  const tap = useTapGesture({ maxDistance: 6, onActivate: (e) => { 'worklet'; scheduleOnRN(sayTap, e.x, e.y); } });
  const gesture = useSimultaneousGestures(move, pinch, useExclusiveGestures(out, twice, tap));

  const font = useFont(require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'), 13), plane = useMemo(planePath, []);
  const picture = useDerivedValue(() => {
    const v = view.value, o = shown.value, F = f.value;
    return createPicture((c) => {
      'worklet';
      const fill = Skia.Paint(), line = Skia.Paint();
      fill.setAntiAlias(true); line.setAntiAlias(true); line.setStyle(PaintStyle.Stroke); line.setStrokeCap(StrokeCap.Round); line.setStrokeJoin(StrokeJoin.Round);
      const shape = (pts: [number, number][], close: boolean) => {
        'worklet';
        const p = Skia.PathBuilder.Make();
        pts.forEach(([lon, lat], i) => { 'worklet'; const q = toScreen(v, F, lat, lon); if (i) p.lineTo(q.x, q.y); else p.moveTo(q.x, q.y); });
        if (close) p.close();
        return p.build();
      };
      for (const a of o.areas) { fill.setColor(rgba(a.color)); c.drawPath(shape(a.pts, true), fill); }
      for (const l of o.lines) { line.setColor(rgba(l.color)); line.setStrokeWidth(l.width); c.drawPath(shape(l.pts, false), line); }
      for (const d of o.dots) {
        const q = toScreen(v, F, d.lat, d.lon);
        if (d.fill[3]) { fill.setColor(rgba(d.fill)); c.drawCircle(q.x, q.y, d.r, fill); }
        line.setColor(rgba(d.rim)); line.setStrokeWidth(d.rimWidth); c.drawCircle(q.x, q.y, d.r + d.rimWidth / 2, line);
      }
      for (const p of o.planes) {
        const q = toScreen(v, F, p.lat, p.lon), k = p.size / 20;
        c.save(); c.translate(q.x, q.y); c.rotate(p.track, 0, 0); c.scale(k, k);
        line.setColor(rgba(p.tone === 'dark' ? [1, 1, 1] : [0.03, 0.04, 0.07], 0.85 * p.alpha)); line.setStrokeWidth(2); c.drawPath(plane, line);
        fill.setColor(rgba(TONES[p.tone], p.alpha)); c.drawPath(plane, fill);
        c.restore();
      }
      if (!font) return;
      for (const w of o.words) {
        const q = toScreen(v, F, w.lat, w.lon), wide = font.measureText(w.text).width;
        if (w.pill) { fill.setColor(rgba([0.039, 0.055, 0.094], 0.9)); c.drawRRect(Skia.RRectXY(Skia.XYWHRect(q.x - wide / 2 - 8, q.y + w.dy - 13, wide + 16, 26), 8, 8), fill); }
        fill.setColor(rgba(w.color)); c.drawText(w.text, q.x - wide / 2, q.y + w.dy + 4.5, fill, font);
      }
    }, Skia.XYWHRect(0, 0, F.width, F.height));
  });
  return (
    <GestureDetector gesture={gesture}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: ground }]}><Canvas style={StyleSheet.absoluteFill} pointerEvents="none"><Picture picture={picture} /></Canvas></View>
    </GestureDetector>
  );
}
