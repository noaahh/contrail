import { BlurView } from 'expo-blur';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewProps, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { AMBER, ON_AMBER, useTheme } from './theme';

// The few pieces every screen is made of: text styles, buttons, glass, rows.
const inter = 'Inter_400Regular', interBold = 'Inter_600SemiBold', space = 'SpaceGrotesk_600SemiBold';
export const TYPE = StyleSheet.create({
  display: { fontFamily: space, fontSize: 32, lineHeight: 38 },
  heading: { fontFamily: space, fontSize: 24, lineHeight: 30 },
  title: { fontFamily: space, fontSize: 23, lineHeight: 28 },
  section: { fontFamily: space, fontSize: 19, lineHeight: 25 },
  row: { fontFamily: space, fontSize: 20, lineHeight: 25 },
  body: { fontFamily: inter, fontSize: 17, lineHeight: 23 },
  support: { fontFamily: inter, fontSize: 15, lineHeight: 20 },
  caption: { fontFamily: inter, fontSize: 13, lineHeight: 18 },
  action: { fontFamily: interBold, fontSize: 17, lineHeight: 22 },
  label: { fontFamily: interBold, fontSize: 15, lineHeight: 20 },
  timer: { fontFamily: interBold, fontSize: 22, lineHeight: 28, fontVariant: ['tabular-nums'] },
});
export function T({ t = 'body', soft, amber, style, ...rest }: TextProps & { t?: keyof typeof TYPE; soft?: boolean; amber?: boolean }) {
  const c = useTheme();
  return <Text {...rest} style={[TYPE[t], { color: amber ? AMBER : soft ? c.soft : c.ink }, style]} />;
}

// iOS's own switches for people who need less: solid panels, no movement.
export function useReduced() {
  const [r, set] = useState({ transparency: false, motion: false });
  useEffect(() => {
    let on = true;
    const read = async () => {
      const [transparency, motion] = await Promise.all([AccessibilityInfo.isReduceTransparencyEnabled(), AccessibilityInfo.isReduceMotionEnabled()]);
      if (on) set({ transparency, motion });
    };
    read().catch(() => {});
    const subs = (['reduceTransparencyChanged', 'reduceMotionChanged'] as const).map((e) => AccessibilityInfo.addEventListener(e, () => void read().catch(() => {})));
    return () => { on = false; subs.forEach((s) => s.remove()); };
  }, []);
  return r;
}

const fades = { transitionProperty: 'backgroundColor', transitionDuration: 800 } as const;
export function Glass({ style, children, solid, ...rest }: ViewProps & { solid?: boolean }) {
  const c = useTheme(), { transparency } = useReduced(), opaque = solid || transparency;
  return (
    <View {...rest} style={[{ overflow: 'hidden' }, transparency && { borderWidth: 1, borderColor: c.line }, style]}>
      {!opaque && <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />}
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: opaque ? c.sheet : c.glass }, fades]} />
      {children}
    </View>
  );
}
export function Sheet({ style, children, ...rest }: ViewProps) {
  const c = useTheme();
  return <Animated.View {...rest} style={[{ backgroundColor: c.sheet }, fades, style]}>{children}</Animated.View>;
}

// SF Symbols on iOS; the Material names are only for the browser screenshots.
const WEB: Record<string, string> = {
  ellipsis: 'more_horiz', 'location.north.fill': 'navigation', 'chevron.up': 'keyboard_arrow_up', 'chevron.down': 'keyboard_arrow_down', 'chevron.right': 'chevron_right', 'chevron.left': 'chevron_left',
  xmark: 'close', scope: 'center_focus_weak', checkmark: 'check', 'checkmark.circle.fill': 'check_circle', airplane: 'flight', 'book.closed': 'menu_book', clock: 'schedule', gearshape: 'settings',
  'arrow.clockwise': 'refresh', 'wifi.slash': 'wifi_off', 'arrow.up': 'arrow_upward', 'arrow.down': 'arrow_downward', book: 'menu_book', house: 'home', map: 'map', 'cloud.sun': 'partly_cloudy_day', 'house.fill': 'home', 'location.fill': 'near_me', mappin: 'location_on', 'viewfinder': 'filter_center_focus', trash: 'delete', 'info.circle': 'info',
  'sunset.fill': 'wb_twilight', 'sun.max': 'light_mode', 'clock.arrow.circlepath': 'history', location: 'near_me', 'arrow.left': 'arrow_back',
};
export function Icon({ name, size = 19, color, style }: { name: string; size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const c = useTheme();
  return <SymbolView name={{ ios: name as any, web: (WEB[name] ?? 'circle') as any }} size={size} weight={{ ios: 'medium', android: undefined as any }} tintColor={color ?? c.ink} style={[{ width: size, height: size }, style]} />;
}

type BtnProps = { title: string; onPress?: () => void; primary?: boolean; icon?: string; trailing?: string; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>; hint?: string; textStyle?: StyleProp<TextStyle>; small?: boolean; selected?: boolean };
export function Btn({ title, onPress, primary, icon, trailing, disabled, busy, style, hint, textStyle, small, selected }: BtnProps) {
  const c = useTheme(), col = primary ? ON_AMBER : c.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={hint} accessibilityState={{ disabled: !!disabled, busy: !!busy, selected }} disabled={disabled || busy} onPress={onPress}
      style={({ pressed }) => [styles.btn, small && { minHeight: 44 }, { backgroundColor: primary ? AMBER : c.fill, opacity: disabled ? 0.55 : pressed ? 0.86 : 1 }, style]}>
      {busy ? <ActivityIndicator color={col} /> : icon ? <Icon name={icon} size={17} color={col} /> : null}
      <Text style={[small ? TYPE.label : TYPE.action, { color: col, flexShrink: 1, textAlign: 'center' }, textStyle]}>{title}</Text>
      {trailing ? <Icon name={trailing} size={15} color={col} /> : null}
    </Pressable>
  );
}
export function Round({ icon, label, onPress, style, color }: { icon: string; label: string; onPress: () => void; style?: StyleProp<ViewStyle>; color?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [{ opacity: pressed ? 0.86 : 1 }, style]}>
      <Glass style={styles.round}><Icon name={icon} color={color} /></Glass>
    </Pressable>
  );
}
// Two actions side by side, one above the other in the largest text sizes.
export function Pair({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }, style]}>{children}</View>;
}
export const half = { flexGrow: 1, flexBasis: '45%' } as const, whole = { flexGrow: 1, flexBasis: '100%' } as const;

// under: a line below the title, which is then a little smaller.
export function SheetHead({ title, under, onDone, done = 'Done' }: { title: string; under?: string | null; onDone: () => void; done?: string }) {
  return (
    <View style={styles.head}>
      <View style={{ flex: 1 }}>
        <T t={under === undefined ? 'heading' : 'title'} accessibilityRole="header">{title}</T>
        {under ? <T t="caption" soft>{under}</T> : null}
      </View>
      <TextBtn title={done} onPress={onDone} />
    </View>
  );
}
export function TextBtn({ title, onPress, style }: { title: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} hitSlop={8} style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }, style]}>
      <T t="action" amber>{title}</T>
    </Pressable>
  );
}
export const Line = () => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: useTheme().line }} />;

const styles = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  head: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
