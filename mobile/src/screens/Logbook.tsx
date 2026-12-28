import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { memo, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngine, useLog, useSession } from '../state/session';
import { counts, only, sessionsOf, type Counts, type Seen, type Watch } from '../lib/sessions';
import { SheetHead, T } from '../ui/kit';
import { AMBER, ON_AMBER, useTheme } from '../ui/theme';
import { Ticket } from '../ui/Ticket';
import { Note, useMeasures } from '../ui/TimeRow';
import type { Routes } from './Sky';

// Every plane you marked, as a collection of ticket stubs by watching session. Tapping a type leaves
// only its planes. What is on this phone shows whatever the server is doing.
export function Logbook() {
  const nav = useNavigation<NativeStackNavigationProp<Routes>>(), { params } = useRoute<RouteProp<Routes, 'Logbook'>>(), { log, config, clock, engine } = useSession(), book = useLog(), { feed, network } = useEngine();
  const c = useTheme(), inset = useSafeAreaInsets(), { side } = useMeasures(), [type, setType] = useState<string | null>(null), [failed, setFailed] = useState(false);
  const sum = useMemo(() => counts(book.log), [book.log]), chosen = sum.types.some((t) => t.family === type) ? type : null; // its last one may be gone
  const all = useMemo(() => sessionsOf(book.log, book.waiting, config.location, clock.now()), [book.log, book.waiting]), sessions = useMemo(() => only(all, chosen), [all, chosen]);
  const offline = !network || feed.state === 'offline';
  const note = failed ? 'Couldn’t save. Try again.' : !book.failed ? null : offline ? (book.loaded ? 'Offline · showing saved sightings.' : 'Connect to load your logbook.') : 'Couldn’t load sightings.';
  const remove = (s: Seen, close?: () => void) => Alert.alert('Remove this sighting?', undefined, [{ text: 'Cancel', style: 'cancel', onPress: close }, { text: 'Remove', style: 'destructive', onPress: () => setFailed(!log.remove(s.id)) }]);
  return (
    <View style={{ flex: 1, backgroundColor: c.sheet, paddingTop: 14 }}>
      <View style={{ paddingHorizontal: side }}><SheetHead title="Logbook" onDone={() => nav.goBack()} /></View>
      {note && <Note title={note} onRetry={book.failed ? () => { engine.retry(); void log.load(); } : undefined} />}
      <SectionList<Seen, Watch> sections={sessions} keyExtractor={(s) => s.id} stickySectionHeadersEnabled={false} initialNumToRender={8}
        refreshing={false} onRefresh={() => void log.load()} contentContainerStyle={{ paddingBottom: inset.bottom + 24 }}
        ListHeaderComponent={book.log.length ? <Sum {...sum} chosen={chosen} onChoose={setType} /> : undefined}
        ListEmptyComponent={book.loading || !book.loaded ? (note ? undefined : <T soft style={{ paddingHorizontal: side, paddingTop: 24 }}>Opening logbook…</T>) : (
          <View style={{ paddingHorizontal: side, paddingTop: 24 }}><T t="title" accessibilityRole="header">No sightings yet.</T><T t="support" soft style={{ marginTop: 6 }}>Tap Spotted it when you see a plane.</T></View>
        )}
        renderSectionHeader={({ section: w }) => (
          <View accessible accessibilityRole="header" style={[styles.day, { paddingHorizontal: side }]}><T t="section">{w.day}</T><T t="caption" soft style={{ fontVariant: ['tabular-nums'] }}>{w.when}</T></View>
        )}
        renderItem={({ item }) => <Stub seen={item} side={side} marked={item.id === params?.open} onRemove={remove} />} />
    </View>
  );
}

// The whole logbook in three figures, and its types to choose from.
function Sum({ figures, types, chosen, onChoose }: Counts & { chosen: string | null; onChoose: (family: string | null) => void }) {
  const c = useTheme(), { side } = useMeasures();
  return (
    <View style={{ paddingTop: 8 }}>
      <View style={[styles.figures, { paddingHorizontal: side }]}>
        {figures.map(([n, what]) => <View key={what} accessible accessibilityLabel={`${n} ${what}`} style={{ flexGrow: 1 }}><T t="display" amber style={{ fontVariant: ['tabular-nums'] }}>{n}</T><T t="caption" soft>{what}</T></View>)}
      </View>
      {types.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 16 }} contentContainerStyle={{ paddingHorizontal: side, gap: 8 }}>
          {types.map(({ family, n }) => {
            const on = family === chosen, color = on ? ON_AMBER : c.ink;
            return (
              <Pressable key={family} accessibilityRole="button" accessibilityLabel={`${family}, ${n}`} accessibilityHint={on ? 'Shows all types' : 'Shows only this type'} accessibilityState={{ selected: on }} onPress={() => onChoose(on ? null : family)}
                style={({ pressed }) => [styles.type, { backgroundColor: on ? AMBER : c.fill, opacity: pressed ? 0.7 : 1 }]}><T t="label" style={{ color }}>{family}</T><T t="label" style={{ color: on ? ON_AMBER : AMBER, fontVariant: ['tabular-nums'] }}>{n}</T></Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const said = (s: Seen) => [s.name, s.time, s.from && s.to ? `${s.from.city ?? s.from.code} to ${s.to.city ?? s.to.code}` : s.big, s.detail, s.first && `First ${s.first}`, s.waiting && 'Waiting to sync'].filter(Boolean).join(', ');
// marked: the one that led here, from “Already spotted”.
const Stub = memo(function Stub({ seen: s, side, marked, onRemove }: { seen: Seen; side: number; marked: boolean; onRemove: (s: Seen, close?: () => void) => void }) {
  return (
    <Swipeable friction={1.5} overshootRight={false} rightThreshold={44} containerStyle={{ marginBottom: 10 }} childrenContainerStyle={{ paddingHorizontal: side }} renderRightActions={(_p, _t, m) => (
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${s.name}`} onPress={() => onRemove(s, m.close)} style={[styles.remove, { marginRight: side }]}><T t="label" style={{ color: '#fff' }}>Remove</T></Pressable>
    )}>
      <View accessible accessibilityLabel={said(s)} accessibilityActions={[{ name: 'remove', label: 'Remove' }]} onAccessibilityAction={() => onRemove(s)}><Ticket seen={s} marked={marked} /></View>
    </Swipeable>
  );
});

const styles = StyleSheet.create({
  figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 12 },
  type: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
  day: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12, paddingTop: 26, paddingBottom: 10 },
  remove: { width: 92, borderRadius: 16, borderCurve: 'continuous', backgroundColor: '#B3261E', alignItems: 'center', justifyContent: 'center' },
});
