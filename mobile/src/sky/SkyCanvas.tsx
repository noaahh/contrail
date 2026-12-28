import { Canvas, createPicture, Picture, Skia } from '@shopify/react-native-skia';
import { memo } from 'react';
import { StyleSheet } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';
import { paintHills, paintMark, paintOpening, paintPlanes, paintShade, paintSky, paintStars, paintTrails } from './paint';
import type { Sky } from './useSky';

// The one canvas. It redraws when the camera moves or useSky's frame loop says so.
export const SkyCanvas = memo(function SkyCanvas({ sky }: { sky: Sky }) {
  const { kit, scene, backdrop, ridges, skew, chosen, alone, mark, tick, cam } = sky;
  const picture = useDerivedValue(() => {
    const c = cam.value, at = tick.value, b = backdrop.value, r = ridges.value, s = scene.value, only = alone.value, m = mark.value;
    return createPicture((canvas) => {
      'worklet';
      if (!kit || !b) return;
      const t = Date.now() + skew.value;
      paintSky(canvas, kit, c, b);
      paintStars(canvas, c, b);
      if (s && !only) paintTrails(canvas, c, s, b.now, t, chosen.value);
      if (r) paintHills(canvas, kit, c, b, r.now, r.next, r.now === r.next || r.since < 0 ? 0 : Math.min(1, Math.max(0, (at - r.since) / 300)));
      if (s) {
        if (s.opening && s.opening.id === chosen.value && s.opening.at > t && !s.dim) paintOpening(canvas, c, s.opening.dir);
        paintPlanes(canvas, kit, c, s, b.now, t, { chosen: chosen.value, only, ring: !only || !!m?.ring });
      }
      if (b.now.phase === 'day' || b.now.phase === 'golden') paintShade(canvas, c);
      if (m) paintMark(canvas, c, m);
    }, Skia.XYWHRect(0, 0, c.width, c.height));
  });
  // sRGB, not iOS's default P3: the hills' texture holds angles, and a conversion would bend them.
  return <Canvas colorSpace="srgb" style={StyleSheet.absoluteFill} pointerEvents="none"><Picture picture={picture} /></Canvas>;
});
