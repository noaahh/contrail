import { Canvas, Circle, DashPathEffect, Group as Layer, LinearGradient, Path, Rect, Line as Stroke, vec } from '@shopify/react-native-skia';
import { memo, useEffect, useMemo } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { GestureDetector, usePanGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { Phase } from '../engine/heavens';
import { BASE_Y, HIGH, LANE, LIGHTS, MARK_Y, MID, nearest, RING, xOf, STEP_MS, ticksOf, type Group } from '../lib/strip';
import { Icon, T } from './kit';
import { AMBER, useTheme } from './theme';
import { DIM, useMeasures } from './TimeRow';

// 20 minutes as a picture: the light in its own lane on top, the planes below it, the ticks under the
// ground. A time chart and nothing else: the ridges and the height of the planes say nothing.
const PLANE = 'M12 0Q11 -2 4 -1.5L-2 -10H-4L-1 -1.5L-9 -1L-11 -4H-12L-11 0L-12 4H-11L-9 1L-1 1.5L-4 10H-2L4 1.5Q11 2 12 0', TILT = [{ rotate: (-23 * Math.PI) / 180 }];
const FAR = 'M0 129L28 114 50 120 84 110 107 116 165 118 218 101 248 105 283 118 306 113 342 126 393 106V145H0Z', NEAR = 'M0 137L53 125 86 134 158 116 197 122 258 115 320 132 393 121V148H0Z';
const STARS = Array.from({ length: 42 }, (_, i) => `M${(i * 71) % 393} ${(i * 43) % 98}h.01`).join('');

const Backdrop = memo(function Backdrop({ width, phase, ground, ticks }: { width: number; phase: Phase; ground: string; ticks: number[] }) {
  const wide = [{ scaleX: width / 393 }];
  return (
    <>
      <Rect x={0} y={0} width={width} height={142}><LinearGradient start={vec(0, 0)} end={vec(0, 142)} colors={LIGHTS[phase]} positions={[0, MID, 1]} /></Rect>
      {(phase === 'dusk' || phase === 'night') && <Path path={STARS} transform={wide} color="#ffffff85" style="stroke" strokeCap="round" strokeWidth={1.3} />}
      <Layer transform={wide}><Path path={FAR} color="#1e263e80" /><Path path={NEAR} color={ground} /></Layer>
      {ticks.map((x) => <Stroke key={x} p1={vec(x, 40)} p2={vec(x, HIGH)} color="#ffffff30"><DashPathEffect intervals={[2, 5]} /></Stroke>)}
      <Stroke p1={vec(0, LANE - 0.5)} p2={vec(width, LANE - 0.5)} color="#ffffff25" />
    </>
  );
});

// hot: the one under the finger, while there is one.
type MarkProps = { g: Group; on: boolean; hot: SharedValue<string | null>; still: boolean };
function useMark({ g, on, hot, still }: MarkProps) {
  const x = useSharedValue(g.x);
  // Time moves it a hair a second; only a jump is worth a movement.
  useEffect(() => { x.value = still || Math.abs(g.x - x.value) < 3 ? g.x : withTiming(g.x, { duration: 180, easing: Easing.out(Easing.quad) }); }, [g.x, still]);
  const lit = useDerivedValue(() => ((hot.value == null ? on : hot.value === g.key) ? 1 : 0), [on, g.key]);
  return { x, lit };
}
function Marker(props: MarkProps) {
  const { g } = props, { x, lit } = useMark(props), many = g.ids.length > 1, move = useDerivedValue(() => [{ translateX: x.value }]), dull = useDerivedValue(() => 1 - lit.value);
  const dash = (a: number, b: number) => (g.rough ? <DashPathEffect intervals={[a, b]} /> : null);
  const stem = (from: number, color: string) => <><Stroke p1={vec(0, from)} p2={vec(0, BASE_Y)} color={color} strokeWidth={1.5}>{dash(3, 4)}</Stroke><Circle cx={0} cy={BASE_Y} r={3} color={color === AMBER ? AMBER : '#ffffff'} /></>;
  const ring = (r: number, fill: string, color: string, w: number) => <><Circle cx={0} cy={MARK_Y} r={r} color={fill} /><Circle cx={0} cy={MARK_Y} r={r} color={color} style="stroke" strokeWidth={w}>{dash(3, 4)}</Circle></>;
  const plane = (color: string) => (many ? null : <Layer transform={[{ translateY: MARK_Y }]}><Path path={PLANE} transform={TILT} color={color} /></Layer>);
  const small = g.rough ? 18 : 17, solid = g.rough ? 18 : RING;
  return (
    <Layer transform={move}>
      <Layer opacity={dull}>{stem(many || g.rough ? MARK_Y + small : MARK_Y + 6, '#ffffff90')}{(many || g.rough) && ring(small, many ? '#151a32' : '#14182b88', '#ffffff', 1.2)}{plane('#ffffff')}</Layer>
      <Layer opacity={lit}>{stem(MARK_Y + solid, AMBER)}{ring(solid, '#13192e', AMBER, 2)}{plane(AMBER)}</Layer>
    </Layer>
  );
}
function Count(props: MarkProps) {
  const { x, lit } = useMark(props), at = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - 22 }], color: lit.value ? AMBER : '#ffffff' }));
  return <Animated.Text maxFontSizeMultiplier={1.5} style={[styles.count, at]}>{props.g.ids.length}</Animated.Text>;
}

export type StripProps = {
  start: number; groups: Group[]; focus: string | null; onFocus: (id: string) => void;
  labels: (string | null)[]; now?: boolean;                             // under the five ticks; now: the first one is the present
  lane: string; sunset?: { x: number; words: 'left' | 'right' | null } | null; onLane?: () => void;
  phase: Phase; from?: number;                                          // from: nothing is known before it
  dim?: boolean; still: boolean; onHold?: (on: boolean) => void;
  label: string; said: string; onStep: (by: number) => void;            // VoiceOver goes from flight to flight
};
export function Strip({ start, groups, focus, onFocus, labels, now, lane, sunset, onLane, phase, from, dim, still, onHold, label, said, onStep }: StripProps) {
  const c = useTheme(), { width, side, scale } = useMeasures(), hot = useSharedValue<string | null>(null);
  const shown = ticksOf(width, scale).filter((i) => labels[i] != null), at = (i: number) => xOf(start + i * STEP_MS, start, width), grid = useMemo(() => [0, 1, 2, 3, 4].map((i) => xOf(i * STEP_MS, 0, width)), [width]);
  const xs = groups.map((g) => g.x), keys = groups.map((g) => g.key);
  const lift = () => requestAnimationFrame(() => { hot.value = null; }); // once the choice is drawn
  const take = (key: string, whole: boolean) => { const g = groups.find((x) => x.key === key); if (g && !(whole && focus && g.ids.includes(focus))) onFocus(g.key); lift(); };
  const hold = (on: boolean) => onHold?.(on), light = () => onLane?.();
  const drag = usePanGesture({
    activeOffsetX: [-8, 8], failOffsetY: [-8, 8],
    onActivate: () => { 'worklet'; scheduleOnRN(hold, true); },
    onUpdate: (e) => { 'worklet'; const i = nearest(xs, e.x); hot.value = i < 0 ? null : keys[i]; },
    onDeactivate: () => { 'worklet'; if (hot.value != null) scheduleOnRN(take, hot.value, true); },
    onFinalize: (e) => { 'worklet'; if (e.canceled) hot.value = null; scheduleOnRN(hold, false); },
  });
  const tap = useTapGesture({
    maxDuration: 400, maxDistance: 8,
    onActivate: (e) => {
      'worklet';
      if (e.y < LANE) { scheduleOnRN(light); return; }
      const i = nearest(xs, e.x, 22);
      if (i >= 0) { hot.value = keys[i]; scheduleOnRN(take, keys[i], false); }
    },
  });
  const gesture = useSimultaneousGestures(drag, tap), act = ({ nativeEvent: { actionName: a } }: AccessibilityActionEvent) => onStep(a === 'increment' ? 1 : -1);
  const words = { top: Math.max(2, (LANE - 18 * scale) / 2) }, edge = from == null || from <= start ? 0 : xOf(from, start, width);
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false} accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: said }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={act}>
        <View style={{ opacity: dim ? DIM : 1 }}>
          <Canvas style={{ width, height: HIGH }} pointerEvents="none">
            <Backdrop width={width} phase={phase} ground={c.sheet} ticks={grid} />
            {edge > 0 && <Rect x={0} y={LANE} width={edge} height={HIGH - LANE} color={c.sheet} opacity={0.8} />}
            {groups.map((g) => <Marker key={g.key} g={g} on={!!focus && g.ids.includes(focus)} hot={hot} still={still} />)}
          </Canvas>
          {groups.map((g) => g.ids.length > 1 && <Count key={g.key} g={g} on={!!focus && g.ids.includes(focus)} hot={hot} still={still} />)}
          {sunset && <Icon name="sunset.fill" size={22} color={AMBER} style={{ position: 'absolute', left: sunset.x - 11, top: LANE / 2 - 12 }} />}
          {(!sunset || sunset.words) && <T t="caption" amber={!!sunset} style={[styles.lane, words, !sunset ? { left: side, color: '#ffffff' } : sunset.words === 'right' ? { left: sunset.x + 19 } : { right: width - sunset.x + 19 }]}>{lane}</T>}
        </View>
        <View style={{ height: 6 + 18 * scale + 7 }}>
          {shown.map((i) => <T key={i} t="caption" soft amber={now && i === 0} style={[styles.tick, { left: at(i) - 60 }]}>{labels[i]}</T>)}
        </View>
      </View>
    </GestureDetector>
  );
}
const styles = StyleSheet.create({
  count: { position: 'absolute', left: 0, top: MARK_Y - 12, width: 44, height: 24, lineHeight: 24, textAlign: 'center', fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  lane: { position: 'absolute', fontFamily: 'Inter_600SemiBold' },
  tick: { position: 'absolute', top: 6, width: 120, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
