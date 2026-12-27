import { useRef, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { phaseOf } from '@core/theme.js';
import { parseCoords, standing } from '@core/place.js';
import { useEngine, useSession } from '../state/session';
import type { Phase } from '../engine/heavens';
import type { Point } from '../lib/place';
import { Btn, Icon, Sheet, T, TYPE } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';
import type { MapHandle } from './Canvas';
import { MapLayer } from './MapLayer';
import { fromScreen, zoomFor, type MapView } from './mercator';
import { ink } from './overlay';

// "On the map": a place to look from, for this outing. Nothing is watched there, and the server
// hears of it, only once it is confirmed.
export function Picker({ start, onCancel, onPick }: { start: Point; onCancel: () => void; onPick: (p: Point) => void }) {
  const { config } = useSession(), { sunAlt } = useEngine(), c = useTheme(), inset = useSafeAreaInsets(), size = useWindowDimensions(), map = useRef<MapHandle>(null);
  const [tall, setTall] = useState(300 + inset.bottom), [text, setText] = useState(''), [bad, setBad] = useState(false), frame = { width: size.width, height: size.height, top: inset.top + 8, bottom: tall };
  const first = useRef<MapView>({ lat: start.lat, lon: start.lon, zoom: zoomFor(4000, size.width / 2, start.lat) }).current, [view, setView] = useState(first);
  const phase = phaseOf(sunAlt) as Phase, dark = phase === 'dusk' || phase === 'night', { dist, away, atHome } = (standing(config, view, null) as any).where;
  const far = atHome ? 'At home' : `${dist < 1000 ? `${Math.round(dist / 100) * 100} m` : dist < 10000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist / 1000)} km`} from home`;
  function go() { const p = parseCoords(text) as Point | null; setBad(!p); if (p) map.current?.fly({ ...p, zoom: view.zoom }); }
  const home = { lat: config.location.lat, lon: config.location.lon };
  return (
    <View style={StyleSheet.absoluteFill}>
      <MapLayer ref={map} style={config.map} dark={dark} phase={phase} frame={frame} start={first} onView={(v) => setView(v)} onTap={(x, y) => map.current?.fly({ ...fromScreen(view, frame, x, y), zoom: view.zoom })}
        overlay={{ areas: [], lines: [], planes: [], dots: [{ ...home, r: 5, fill: ink(dark, 1), rim: ink(!dark, 1), rimWidth: 1.5 }], words: [{ ...home, text: 'Home', dy: 16, color: ink(dark, 0.9), pill: false }] }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: size.width / 2 - 18, top: frame.top + (size.height - frame.top - tall) / 2 - 36 }}><Icon name="mappin" size={36} color={AMBER} /></View>
      <KeyboardAvoidingView behavior="padding" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
        <Sheet style={styles.sheet} onLayout={(e) => setTall(Math.round(e.nativeEvent.layout.height))}>
          <View style={{ padding: 20, paddingBottom: inset.bottom + 12 }}>
            <T t="heading" accessibilityRole="header">Stand here?</T>
            <T t="support" soft style={{ marginTop: 4 }}>{far}</T>
            {away && <T t="caption" soft style={{ marginTop: 4 }}>Your server will receive this point while you look.</T>}
            <T t="support" style={{ marginTop: 16 }}>Or paste coordinates or a map link</T>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <TextInput value={text} onChangeText={(v) => { setText(v); setBad(false); }} onSubmitEditing={go} accessibilityLabel="Coordinates or a map link" autoCapitalize="none" autoCorrect={false} returnKeyType="go" clearButtonMode="while-editing"
                style={[TYPE.body, { lineHeight: undefined, flex: 1, height: 44, borderRadius: 12, paddingHorizontal: 12, color: c.ink, backgroundColor: c.fill }]} />
              <Btn small title="Go" disabled={!text.trim()} onPress={go} />
            </View>
            {bad && <T t="caption" accessibilityLiveRegion="polite" style={{ marginTop: 4 }}>Enter coordinates or paste a map link.</T>}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <Btn title="Cancel" onPress={onCancel} style={{ flex: 1 }} />
              <Btn primary title="Stand here" onPress={() => onPick({ lat: view.lat, lon: view.lon })} style={{ flex: 1 }} />
            </View>
          </View>
        </Sheet>
      </KeyboardAvoidingView>
    </View>
  );
}
const styles = StyleSheet.create({ sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderCurve: 'continuous' } });
