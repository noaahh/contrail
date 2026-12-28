import { useNavigation } from '@react-navigation/native';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLog, useSession } from '../state/session';
import { MIN_ELEVS } from '@core/choices.js';
import { settings, useSettings } from '../state/settings';
import { hostOf, type Config } from '../lib/server';
import { Icon, Line, SheetHead, T, TextBtn } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';
import { Connect } from './Connect';
import { choose } from './Place';

export function SettingsScreen({ onServer }: { onServer: (origin: string, config: Config) => void }) {
  const nav = useNavigation(), c = useTheme(), s = useSettings(), { origin } = useSession(), { pending } = useLog(), inset = useSafeAreaInsets(), [server, setServer] = useState(false);
  const set = settings.set, deg = `${s.correction > 0 ? '+' : s.correction < 0 ? '−' : ''}${Math.abs(s.correction)}°`;
  return (
    <View style={{ flex: 1, backgroundColor: c.sheet, paddingTop: 14 }}>
      <View style={{ paddingHorizontal: 20 }}><SheetHead title="Settings" onDone={() => nav.goBack()} /></View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: inset.bottom + 24 }}>
        <Head>Finding planes</Head>
        <Group>
          <Toggle title="Look around with the phone" hint="Turn your phone to move the sky. Drag to pause." on={s.follow !== false} onChange={(follow) => set({ follow })} />
          <Row title="Compass correction">
            <TextBtn title="−" onPress={() => set({ correction: Math.max(-30, s.correction - 1) })} style={styles.step} />
            <T accessibilityLabel={`${s.correction} degrees`} style={{ minWidth: 44, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{deg}</T>
            <TextBtn title="+" onPress={() => set({ correction: Math.min(30, s.correction + 1) })} style={styles.step} />
          </Row>
          <Toggle title="Low power" on={s.lowPower} onChange={(lowPower) => set({ lowPower })} />
          <Toggle title="Guidance taps" on={s.taps} onChange={(taps) => set({ taps })} />
          <Row title="Count passes from" value={`${s.minElev}°`} last onPress={() => choose('Count passes from', MIN_ELEVS.map((d) => `${d}° up`), (i) => set({ minElev: MIN_ELEVS[i] }))} />
        </Group>
        <T t="caption" soft style={styles.foot}>Lower planes can hide behind trees and roofs.</T>
        <Head>Connection</Head>
        <Group><Row title="Server address" value={hostOf(origin)} last onPress={() => setServer(true)} /></Group>
        {pending > 0 && <T t="caption" soft style={styles.foot}>Sightings will sync when you reconnect to this server.</T>}
      </ScrollView>
      <Modal visible={server} animationType="slide" onRequestClose={() => setServer(false)}>
        <Connect start={origin} action="Save" onCancel={() => setServer(false)} onDone={(o, config) => { setServer(false); nav.goBack(); onServer(o, config); }} />
      </Modal>
    </View>
  );
}
const Head = ({ children }: { children: string }) => <T t="label" soft accessibilityRole="header" style={{ marginTop: 24, marginBottom: 8, marginHorizontal: 16 }}>{children}</T>;
const Group = ({ children }: { children: ReactNode }) => <View style={{ borderRadius: 18, borderCurve: 'continuous', backgroundColor: useTheme().fill, overflow: 'hidden' }}>{children}</View>;
function Row({ title, hint, value, children, onPress, last }: { title: string; hint?: string; value?: string; children?: ReactNode; onPress?: () => void; last?: boolean }) {
  const inside = (
    <View style={styles.row}>
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: hint ? 0 : 'auto' }}><T>{title}</T>{hint && <T t="caption" soft>{hint}</T>}</View>
      {value != null && <T t="support" amber numberOfLines={1} style={{ flexShrink: 1 }}>{value}</T>}{children}
      {onPress && <Icon name="chevron.right" size={13} color={AMBER} />}
    </View>
  );
  return <>{onPress ? <Pressable accessibilityRole="button" accessibilityLabel={value ? `${title}, ${value}` : title} onPress={onPress}>{inside}</Pressable> : inside}{!last && <View style={{ marginLeft: 16 }}><Line /></View>}</>;
}
const Toggle = ({ title, hint, on, onChange }: { title: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) =>
  <Row title={title} hint={hint}><Switch accessibilityLabel={title} accessibilityHint={hint} value={on} onValueChange={onChange} trackColor={{ true: AMBER }} /></Row>;
const styles = StyleSheet.create({
  row: { minHeight: 52, paddingHorizontal: 16, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 12 },
  step: { width: 44, alignItems: 'center' }, foot: { marginTop: 8, marginHorizontal: 16 },
});
