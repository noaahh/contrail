import { Canvas, Circle, DashPathEffect, Group, LinearGradient, Path, Rect, Line as Stroke, vec } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import type { Fresh, SkyView } from '../lib/flight';
import { angleAt, ARC, EYE_X, FAR, HORIZON, MID, NEAR, RAY, RING, SKIES } from '../lib/plot';
import { T } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';

// How high the plane stands, drawn from the side: a ray at its real angle over a made-up horizon.
// Neither the ridges nor the way the plane points say anything about this sky.
const HILLS = [
  { d: 'M0 180L30 177 59 181 92 174 114 179 158 173 189 177 205 171 216 172 260 163 294 175 320 163 353 170V500H0Z', c: FAR },
  { d: 'M0 185L31 183 57 190 96 186 146 181 170 184 192 179 243 185 276 182 310 176 353 181V500H0Z', c: NEAR },
];
const PLANE = 'M-11 0L-13 -6H-10L-6 -2H-1L-5 -7H-2L4 -2Q10 -2 12 1Q12 3 6 3H3L-2 7H-5L-1 3H-7Z', WHITE = '#ffffff', PALE = '#ecf0fb';

export function SkyPlot({ view, elevation, fresh, still }: { view: SkyView; elevation: number; fresh: Fresh; still: boolean }) {
  const { phase } = useTheme(), { width, fontScale } = useWindowDimensions(), sky = SKIES[phase];
  const large = fontScale >= 1.3 || width < 340, k = Math.min(1.5, Math.max(1, fontScale)); // large: the distance joins the lines above the drawing
  const [box, setBox] = useState({ w: width - 40, h: 224 }), [foot, setFoot] = useState(18);
  const y = box.h - foot - 18, a = useSharedValue(elevation);
  useEffect(() => { a.value = still ? elevation : withTiming(elevation, { duration: 300 }); }, [elevation, still]);
  const tip = useDerivedValue(() => { const e = (a.value * Math.PI) / 180; return vec(EYE_X + RAY * k * Math.cos(e), y - RAY * k * Math.sin(e)); }, [y, k]);
  const arc = useDerivedValue(() => { const e = (a.value * Math.PI) / 180, r = ARC * k; return `M${EYE_X + r} ${y}A${r} ${r} 0 0 0 ${EYE_X + r * Math.cos(e)} ${y - r * Math.sin(e)}`; }, [y, k]);
  const wedge = useDerivedValue(() => `${arc.value}L${EYE_X} ${y}Z`, [y]);
  const ring = useDerivedValue(() => [{ translateX: tip.value.x }, { translateY: tip.value.y }, { scale: k }], [k]);
  const at = angleAt(elevation, k), white = { color: WHITE }, pale = { color: PALE };
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={view.said} style={styles.box} onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setBox({ w, h }); }}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Rect x={0} y={0} width={box.w} height={box.h}><LinearGradient start={vec(0, 0)} end={vec(0, box.h)} colors={sky} positions={[0, MID, 1]} /></Rect>
        <Group transform={[{ translateY: y - HORIZON }, { scaleX: box.w / 353 }]}>{HILLS.map(({ d, c }) => <Path key={d} path={d} color={c[0]} opacity={c[1]} />)}</Group>
        <Stroke p1={vec(EYE_X, y)} p2={vec(box.w - 30, y)} color="#ffffff70"><DashPathEffect intervals={[3, 4]} /></Stroke>
        {view.ray && (
          <>
            <Path path={wedge} color={AMBER} opacity={0.14} />
            <Path path={arc} color={AMBER} style="stroke" strokeWidth={1} />
            <Stroke p1={vec(EYE_X, y)} p2={tip} color={AMBER} strokeWidth={1.5} />
            <Group transform={ring}>
              <Circle cx={0} cy={0} r={RING} color="#15243a" /><Circle cx={0} cy={0} r={RING} color={AMBER} style="stroke" strokeWidth={1.5} />
              <Path path={PLANE} color={AMBER} />
            </Group>
          </>
        )}
        <Circle cx={EYE_X} cy={y} r={4} color={WHITE} />
      </Canvas>
      <View style={styles.head}>
        <View style={styles.row}>
          <T t="caption" style={pale}>{view.label}</T>
          <View style={styles.word}>{fresh.state === 'live' && <View style={styles.dot} />}<T t="caption" style={white}>{fresh.word}</T></View>
        </View>
        <T t="title" style={[white, { marginTop: 3 }]}>{view.title}</T>
        {large && <T t="support" style={[white, { marginTop: 3 }]}>{view.km} km away{view.ray ? '' : ` · ${view.angle}`}</T>}
      </View>
      <View style={{ height: 123 * k + 9 }}>
        {view.ray ? <T t="caption" style={[white, styles.angle, { left: EYE_X + at.x, bottom: 9 + at.up }]}>{view.angle}</T> : large ? null : <T t="caption" style={[white, styles.angle, { left: EYE_X, bottom: 17 }]}>{view.angle}</T>}
        {!large && <View style={styles.away}><T style={[white, styles.km]}>{view.km} km</T><T t="caption" style={white}>away</T></View>}
      </View>
      <View style={[styles.row, styles.foot]} onLayout={(e) => setFoot(e.nativeEvent.layout.height)}>
        <T t="caption" style={white}>{view.from}</T>{view.bearing && <T t="caption" style={white}>{view.bearing}</T>}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  box: { borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden' },
  head: { paddingTop: 15, paddingHorizontal: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 },
  word: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: AMBER },
  angle: { position: 'absolute', fontFamily: 'Inter_600SemiBold', fontVariant: ['tabular-nums'] },
  away: { position: 'absolute', right: 20, bottom: 47, alignItems: 'flex-end' },
  km: { fontFamily: 'Inter_600SemiBold', fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums'] },
  foot: { paddingHorizontal: 20, marginBottom: 9 },
});
