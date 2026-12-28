import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';
import { ActionSheetIOS, Linking, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useEngine, useLocation, useSession } from '../state/session';
import { EYE_HEIGHTS } from '@core/choices.js';
import { NAME_MAX, withLandmark } from '@core/landmarks.js';
import { settings, useSettings } from '../state/settings';
import { standLine } from '../passes/status';
import { Btn, Icon, Line, SheetHead, T, TextBtn, TYPE } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';
import { SheetScreen } from './SheetScreen';
import type { Routes } from './Sky';

const HEIGHTS = EYE_HEIGHTS.map(([m, label]) => [m, `${label} · ${m} m`] as [number, string]);

// A native list to choose one from.
export function choose(title: string, options: string[], onPick: (i: number) => void) {
  // The browser build has no such list: the screenshots say what they would tap.
  if (Platform.OS === 'web') { const i = options.indexOf((globalThis as any).__choose); if (i >= 0) onPick(i); return; }
  ActionSheetIOS.showActionSheetWithOptions({ title, options: [...options, 'Cancel'], cancelButtonIndex: options.length, userInterfaceStyle: 'dark' }, (i) => { if (i < options.length) onPick(i); });
}

export function Place() {
  const nav = useNavigation<NativeStackNavigationProp<Routes>>(), { config, location } = useSession(), { where, access } = useLocation(), { at } = useEngine(), s = useSettings();
  const [marks, setMarks] = useState(false), [busy, setBusy] = useState(false);
  const p = where.place, home = p.kind === 'home', off = access.status === 'denied' || access.status === 'off';
  const eye = home ? s.eyeHome : s.eyeAway, eyeWords = eye == null ? 'As set up' : HEIGHTS.find(([m]) => m === eye)?.[1] ?? `${eye} m`;
  async function here() { setBusy(true); await location.useMine(); setBusy(false); }
  const pickEye = () => {
    const list = home ? [[null, 'As set up'] as const, ...HEIGHTS] : HEIGHTS;
    choose('Your eye height', list.map((x) => x[1]), (i) => settings.set(home ? { eyeHome: list[i][0] } : { eyeAway: list[i][0]! }));
  };
  return (
    <SheetScreen>
      <SheetHead title="Where you stand" onDone={() => nav.goBack()} />
      <T t="support" soft>{standLine(where, config.location, at.dist, at.away)}</T>
      <View style={{ flexDirection: 'row', gap: 6, marginVertical: 16 }}>
        <Choice title="Home" on={home} onPress={() => location.useHome(access.status !== 'granted')} />
        <Choice title="Here" on={p.kind === 'here'} busy={busy} onPress={here} />
        <Choice title="On the map" on={p.kind === 'picked'} wide onPress={() => nav.popTo('Sky', { then: 'pick' })} />
      </View>
      {off && (
        <View style={{ marginBottom: 12 }}>
          <T t="support" soft>{access.status === 'off' ? 'Location Services are off.' : 'Allow location in Settings to follow your walk.'}</T>
          <TextBtn title="Open Settings" onPress={() => void Linking.openSettings()} />
        </View>
      )}
      <Line />
      <Pressable accessibilityRole="button" accessibilityLabel={`Your eye height, ${eyeWords}`} onPress={pickEye} style={styles.row}>
        <T>Your eye height</T>
        <View style={styles.value}><T t="support" amber>{eyeWords}</T><Icon name="chevron.right" size={13} color={AMBER} /></View>
      </Pressable>
      {home && (
        <>
          <Line />
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: marks }} onPress={() => setMarks(!marks)} style={styles.row}>
            <T>Landmarks at home</T><Icon name={marks ? 'chevron.up' : 'chevron.down'} size={13} color={AMBER} />
          </Pressable>
          {marks && <Landmarks />}
        </>
      )}
      <Line />
      <T t="caption" soft style={{ marginTop: 16 }}>Map and terrain tiles are requested for the area you view.</T>
    </SheetScreen>
  );
}
const Choice = ({ title, on, onPress, busy, wide }: { wide?: boolean; title: string; on: boolean; onPress: () => void; busy?: boolean }) =>
  <Btn small primary={on} selected={on} busy={busy} icon={on ? 'checkmark' : undefined} title={title} onPress={onPress} style={{ flex: wide ? 1.4 : 1, minHeight: 48 }} />;

// Names for what stands on the skyline, for Find to point by. They stay on this phone.
function Landmarks() {
  const c = useTheme(), { landmarks, heading } = useSettings();
  const [name, setName] = useState(''), [bearing, setBearing] = useState(String(Math.round(heading) % 360));
  const deg = /^\d{1,3}$/.test(bearing.trim()) ? +bearing : NaN, ok = !!name.trim() && deg >= 0 && deg < 360;
  const save = () => {
    settings.set({ landmarks: withLandmark(landmarks, name, deg) });
    setName('');
  };
  const field = [TYPE.body, { lineHeight: undefined, height: 44, borderRadius: 12, paddingHorizontal: 12, color: c.ink, backgroundColor: c.fill }];
  return (
    <View style={{ paddingBottom: 16 }}>
      {landmarks.map((l) => (
        <View key={l.name} style={styles.row}>
          <T t="support" style={{ flex: 1 }}>{l.name} · {l.bearing}°</T>
          <TextBtn title="Remove" onPress={() => settings.set({ landmarks: landmarks.filter((x) => x !== l) })} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput style={[field, { flex: 1 }]} value={name} onChangeText={setName} maxLength={NAME_MAX} placeholder="Name" accessibilityLabel="Name" placeholderTextColor={c.soft} />
        <TextInput style={[field, { width: 92 }]} value={bearing} onChangeText={setBearing} keyboardType="number-pad" maxLength={3} placeholder="Bearing" accessibilityLabel="Bearing, in degrees" placeholderTextColor={c.soft} />
        <Btn small title="Save" disabled={!ok} onPress={save} />
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  value: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
});
