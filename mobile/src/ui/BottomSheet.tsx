import { createContext, useContext, useEffect, useState, type ReactNode, type Ref } from 'react';
import { Platform, StyleSheet, View, type FlatList as List, type FlatListProps } from 'react-native';
import { FlatList, GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SETTLE } from '../sky/useSky';
import { Sheet } from './kit';
import { useTheme } from './theme';

// Chromium would take the pull for its own scrolling, before anyone is asked.
const web = (top: boolean) => (Platform.OS === 'web' ? ({ touchAction: top ? 'pan-down' : 'pan-y' } as any) : undefined);
const Pull = createContext<{ open: SharedValue<number>; full: number; onDown: () => void } | null>(null);
// The list in the large sheet: pulled down from its top it takes the sheet along, and closes it.
export function SheetList<I>({ ref, ...rest }: FlatListProps<I> & { ref?: Ref<List<I>> }) {
  const { open, full, onDown } = useContext(Pull)!, [top, setTop] = useState(true);
  const pull = usePanGesture({
    enabled: top, activeOffsetY: 10, failOffsetY: -5, failOffsetX: [-12, 12],
    onUpdate: (e) => { 'worklet'; open.value = full - Math.max(0, e.translationY - 10); },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 120 || (e.translationY > 40 && e.velocityY > 500)) scheduleOnRN(onDown);
      open.value = withTiming(full, SETTLE);
    },
  });
  const Any = FlatList as any; // its own type loses the item's
  return <GestureDetector gesture={pull}><View collapsable={false} style={{ flex: 1 }}><Any {...rest} contentContainerStyle={[rest.contentContainerStyle, web(top)]} ref={ref} requireToFail={pull} bounces={!top} scrollEventThrottle={16} onScroll={(e: any) => { rest.onScroll?.(e); setTop(e.nativeEvent.contentOffset.y <= 0.5); }} /></View></GestureDetector>;
}

// The sheet that stays over the sky: one short height with a plane or the next pass in it, and a
// large one. The sky moves with it (cover), and stays touchable above the short height.
export function BottomSheet({ short, full, large, still, cover, onUp, onDown, children, header, body }: {
  short: number; full: number; large: boolean; still: boolean; cover: SharedValue<number>;
  onUp: () => void; onDown: () => void;
  children: ReactNode;                    // the short sheet
  header?: ReactNode; body?: ReactNode;   // the large one
}) {
  const c = useTheme(), to = large ? full : short;
  const open = useSharedValue(to), from = useSharedValue(0);
  useEffect(() => { open.value = still ? to : withTiming(to, SETTLE); }, [to, still]);
  useAnimatedReaction(() => Math.min(open.value, short), (v) => { cover.value = v; }, [short]);
  const pan = usePanGesture({
    activeOffsetY: [-8, 8], failOffsetX: [-20, 20],
    onActivate: () => { 'worklet'; from.value = open.value; },
    onUpdate: (e) => {
      'worklet';
      // Past the short height on the way down it only gives a little.
      const v = Math.min(full, from.value - e.translationY);
      open.value = v < short ? short - (short - v) * 0.4 : v;
    },
    onDeactivate: (e) => {
      'worklet';
      const flung = Math.abs(e.velocityY) > 500, up = flung ? e.velocityY < 0 : e.translationY < -60, down = flung ? e.velocityY > 0 : e.translationY > 60;
      if (up && !large) scheduleOnRN(onUp);
      else if (down) scheduleOnRN(onDown);
      open.value = withTiming(to, SETTLE); // the new height arrives with the next render
    },
  });
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: full - open.value }] }));
  const grabber = <View style={[styles.grabber, { backgroundColor: c.soft }]} accessible={false} />;
  return (
    <Animated.View style={[styles.sheet, { height: full + 40, bottom: -40 }, slide]} pointerEvents="box-none">
      <Sheet style={StyleSheet.absoluteFill} />
      {large ? (
        <>
          <GestureDetector gesture={pan}><View>{grabber}<View style={{ paddingTop: 12, paddingHorizontal: 20 }}>{header}</View></View></GestureDetector>
          <View style={{ flex: 1, marginBottom: 40 }}><Pull.Provider value={{ open, full, onDown }}>{body}</Pull.Provider></View>
        </>
      ) : (
        <GestureDetector gesture={pan}><View style={{ height: full }}>{grabber}{children}</View></GestureDetector>
      )}
    </Animated.View>
  );
}
const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderCurve: 'continuous', overflow: 'hidden' },
  grabber: { position: 'absolute', top: 8, alignSelf: 'center', width: 36, height: 5, borderRadius: 2.5, opacity: 0.4 },
});
