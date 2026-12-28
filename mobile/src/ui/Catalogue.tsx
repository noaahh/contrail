import { Pressable, StyleSheet, View } from 'react-native';
import type { Entry, Missing, Pick } from '../lib/catalogue';
import { MONTH } from '../lib/sessions';
import { Icon, Line, T } from './kit';
import { AMBER, useTheme } from './theme';
import { useMeasures } from './TimeRow';

// The logbook as a catalogue: a tile for each type, with empty places for those that pass over home
// and are not in it yet; airlines and airports as lists.
const day = (ms: number) => { const d = new Date(ms); return `${d.getDate()} ${MONTH[d.getMonth()].slice(0, 3)}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}`; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
// What the sightings of one entry add up to.
export const summary = (e: Entry) => [many(e.n, 'sighting'), e.planes < e.n && `${e.planes} different planes`, e.n > 1 ? `${day(e.first)} to ${day(e.last)}` : day(e.first), e.among.slice(0, 4).join(', ')].filter(Boolean).join(' · ');
const said = (e: Entry) => [e.over, e.name, summary(e), e.rare && 'Rare here'].filter(Boolean).join(', ');

export function Tiles({ types, missing, onOpen }: { types: Entry[]; missing: Missing[]; onOpen: (p: Pick) => void }) {
  const c = useTheme(), { side, stacked, width } = useMeasures(), wide = stacked && width >= 340 ? { width: '100%' as const } : { width: (width - 2 * side - 10) / 2 };
  const head = (t: string, under?: string) => <View style={{ paddingHorizontal: side, paddingTop: 24, paddingBottom: 10 }}><T t="section" accessibilityRole="header">{t}</T>{under && <T t="caption" soft style={{ marginTop: 2 }}>{under}</T>}</View>;
  return (
    <>
      {types.length > 0 && head('In your logbook')}
      <View style={[styles.grid, { paddingHorizontal: side }]}>
        {types.map((e) => (
          <Pressable key={e.key} accessibilityRole="button" accessibilityLabel={said(e)} accessibilityHint="Shows its sightings" onPress={() => onOpen(e)} style={({ pressed }) => [styles.tile, wide, { backgroundColor: c.fill, opacity: pressed ? 0.7 : 1 }]}>
            <View style={{ flexDirection: 'row', gap: 8 }}><T t="caption" soft style={{ flex: 1 }}>{e.over ?? ''}</T><T t="label" amber style={{ fontVariant: ['tabular-nums'] }}>{`× ${e.n}`}</T></View>
            <T t="row">{e.name}</T>
            {e.among.length > 0 && <T t="caption" soft style={{ marginTop: 2 }}>{e.among.slice(0, 3).join(', ')}</T>}
            <View style={{ flex: 1 }} />
            <T t="caption" soft={!e.rare} amber={e.rare} style={{ marginTop: 8 }}>{e.rare ? `Rare here · ${day(e.first)}` : `First ${day(e.first)}`}</T>
          </Pressable>
        ))}
      </View>
      {missing.length > 0 && head('Still to spot', 'They pass over home.')}
      <View style={[styles.grid, { paddingHorizontal: side }]}>
        {missing.map((m) => (
          <View key={m.key} accessible accessibilityLabel={[m.over, m.name, m.note].filter(Boolean).join(', ')} style={[styles.tile, styles.empty, wide, { borderColor: c.soft }]}>
            <T t="caption" soft>{m.over ?? ''}</T><T t="row" soft>{m.name}</T><View style={{ flex: 1 }} /><T t="caption" soft style={{ marginTop: 8 }}>{m.note}</T>
          </View>
        ))}
      </View>
    </>
  );
}

export function Entries({ all, onOpen }: { all: Entry[]; onOpen: (p: Pick) => void }) {
  const c = useTheme(), { side } = useMeasures(), most = all[0]?.n ?? 1;
  if (!all.length) return <T t="support" soft style={{ paddingHorizontal: side, paddingTop: 24 }}>None of your sightings has one.</T>;
  return (
    <View style={{ paddingTop: 10 }}>
      {all.map((e) => (
        <Pressable key={e.key} accessibilityRole="button" accessibilityLabel={said(e)} accessibilityHint="Shows its sightings" onPress={() => onOpen(e)} style={({ pressed }) => ({ paddingHorizontal: side, opacity: pressed ? 0.6 : 1 })}>
          <View style={styles.entry}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10 }}><T t="row">{e.name}</T>{e.over && <T t="support" soft>{e.over}</T>}</View>
              {e.among.length > 0 && <T t="caption" soft style={{ marginTop: 2 }}>{e.among.slice(0, 4).join(', ')}</T>}
              <View style={[styles.share, { width: `${(e.n / most) * 100}%` }]} />
            </View>
            <T t="row" amber style={{ fontVariant: ['tabular-nums'] }}>{e.n}</T>
            <Icon name="chevron.right" size={14} color={c.soft} />
          </View>
          <Line />
        </Pressable>
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { minHeight: 112, padding: 14, borderRadius: 16, borderCurve: 'continuous' },
  empty: { borderWidth: 1, borderStyle: 'dashed', backgroundColor: 'transparent', opacity: 0.75 },
  entry: { minHeight: 72, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  share: { height: 3, borderRadius: 1.5, marginTop: 8, backgroundColor: AMBER },
});
