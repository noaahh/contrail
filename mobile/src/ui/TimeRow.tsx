import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { Icon, Line, T, TextBtn } from './kit';
import { AMBER, useTheme } from './theme';

// What the Sky timeline is made of below its strip. Narrow phones have smaller margins; there, and in
// larger text, the time stands above the name.
export function useMeasures() {
  const { width, fontScale } = useWindowDimensions(), small = width < 340;
  return { width, scale: fontScale, side: small ? 14 : width < 390 ? 16 : 20, col: (width < 390 ? 56 : 61) * Math.max(1, fontScale), gap: small ? 8 : 12, stacked: small || fontScale >= 1.3 };
}

export const DIM = 0.6; // no longer sure to be true
type Words = { time?: string | null; name: string; line?: string | null; why?: string | null; mark?: boolean; said?: string; onPress?: () => void };
function Row({ time, name, line, why, mark, card, go }: Words & { card?: boolean; go: boolean }) {
  const c = useTheme(), { col, gap, stacked } = useMeasures();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap }}>
      <View style={[{ flex: 1 }, !stacked && { flexDirection: 'row', alignItems: 'center', gap }]}>
        {(time || !stacked) && <T style={[styles.time, !stacked && { width: col }, { color: card ? AMBER : c.soft }]}>{time ?? ''}</T>}
        <View style={{ flex: stacked ? undefined : 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><T t="row" amber={card} style={[card ? styles.big : styles.name, { flexShrink: 1 }]}>{name}</T>{mark && <Icon name="checkmark" size={14} color={AMBER} />}</View>
          {line ? <T soft style={styles.line}>{line}</T> : null}
          {why ? <T t="caption" amber style={{ marginTop: 5 }}>{why}</T> : null}
        </View>
      </View>
      {go && <Icon name="chevron.right" size={14} color={c.soft} />}
    </View>
  );
}
const saidOf = (r: Words) => r.said ?? [r.name, r.time, r.line, r.why].filter(Boolean).join(', ');
export function TimeRow({ last, ...r }: Words & { last?: boolean }) {
  const { side } = useMeasures();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={saidOf(r)} onPress={r.onPress} style={({ pressed }) => ({ paddingHorizontal: side, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ minHeight: 65, paddingVertical: 9, justifyContent: 'center' }}><Row {...r} go /></View>
      {!last && <Line />}
    </Pressable>
  );
}
// The one in focus: its name leads on, children are what can be done here.
export function FocusCard({ children, onLayout, dim, ...r }: Words & { children?: ReactNode; dim?: boolean; onLayout?: (e: LayoutChangeEvent) => void }) {
  const { side } = useMeasures();
  return (
    <View onLayout={onLayout} style={[styles.card, { marginHorizontal: side - 12, opacity: dim ? DIM : 1 }]}>
      <Pressable accessibilityRole={r.onPress ? 'button' : 'text'} accessibilityLabel={saidOf(r)} accessibilityState={{ selected: true }} disabled={!r.onPress} onPress={r.onPress} style={({ pressed }) => ({ minHeight: 54, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}><Row {...r} card go={!!r.onPress} /></Pressable>
      {children}
    </View>
  );
}
// A line that opens something: the light, the rest of the list.
export function MoreRow({ title, icon, open, onPress }: { title: string; icon?: string; open?: boolean; onPress: () => void }) {
  const c = useTheme(), { side } = useMeasures();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={open == null ? undefined : { expanded: open }} onPress={onPress} style={({ pressed }) => ({ paddingHorizontal: side, opacity: pressed ? 0.6 : 1 })}>
      <View style={styles.more}>{icon && <Icon name={icon} size={20} color={AMBER} />}<T soft style={[styles.small, { flex: 1 }]}>{title}</T><Icon name={open == null ? 'chevron.right' : open ? 'chevron.up' : 'chevron.down'} size={14} color={c.soft} /></View>
      {icon && <Line />}
    </Pressable>
  );
}
export function Context({ children }: { children: string }) {
  const { side, scale } = useMeasures();
  return <View style={[styles.context, { paddingHorizontal: side }]}><View style={[styles.dot, { marginTop: 9 * scale - 3.5 }]} /><T t="caption" soft style={{ flex: 1 }}>{children}</T></View>;
}
export function Note({ title, onRetry }: { title: string; onRetry?: () => void }) {
  const { side } = useMeasures();
  return <View accessibilityLiveRegion="polite" style={[styles.note, { paddingHorizontal: side }]}><T t="support" soft style={{ flexShrink: 1, flexGrow: 1 }}>{title}</T>{onRetry && <TextBtn title="Retry" onPress={onRetry} style={{ marginVertical: -10 }} />}</View>;
}
const styles = StyleSheet.create({
  time: { fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  name: { fontSize: 18, lineHeight: 23 }, big: { fontSize: 21, lineHeight: 26 },
  line: { fontSize: 14, lineHeight: 20, marginTop: 2 }, small: { fontSize: 14, lineHeight: 20 },
  card: { marginTop: 12, marginBottom: 4, padding: 12, borderRadius: 17, borderCurve: 'continuous', borderWidth: 1, backgroundColor: `${AMBER}0f`, borderColor: `${AMBER}47` },
  more: { minHeight: 52, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10 },
  context: { flexDirection: 'row', gap: 8, paddingTop: 2, paddingBottom: 12 },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: AMBER },
  note: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 16, paddingBottom: 6 },
});
