import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { memo, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngine, useLog, useSession } from '../state/session';
import { catalogue, entryOf, fullName, type Entry, type Pick } from '../lib/catalogue';
import { only, sessionsOf, type Seen, type Watch } from '../lib/sessions';
import { SheetHead, T } from '../ui/kit';
import { Entries, summary, Tiles } from '../ui/Catalogue';
import { AMBER, ON_AMBER, useTheme } from '../ui/theme';
import { Ticket } from '../ui/Ticket';
import { Note, useMeasures } from '../ui/TimeRow';
import type { Routes } from './Sky';

// Every plane you marked: as ticket stubs by watching session, and as a catalogue of types, airlines
// and airports. An entry of the catalogue opens its tickets. What is on this phone shows whatever the server is doing.
export function Logbook() {
  const nav = useNavigation<NativeStackNavigationProp<Routes>>(), { params } = useRoute<RouteProp<Routes, 'Logbook'>>(), { log, config, clock, engine, stats } = useSession(), book = useLog(), { feed, network } = useEngine();
  const c = useTheme(), inset = useSafeAreaInsets(), { side } = useMeasures(), [view, setView] = useState<View4>('sightings'), [pick, setPick] = useState<Pick | null>(null), [failed, setFailed] = useState(false);
  const passing = stats(), cat = useMemo(() => catalogue(book.log, passing, clock.now()), [book.log, passing]), entry = entryOf(cat, pick); // none any more once its last one is taken back
  const all = useMemo(() => sessionsOf(book.log, book.waiting, config.location, clock.now()), [book.log, book.waiting]), sessions = useMemo(() => only(all, entry), [all, entry]);
  const offline = !network || feed.state === 'offline';
  const note = failed ? 'Couldn’t save. Try again.' : !book.failed ? null : offline ? (book.loaded ? 'Offline · showing saved sightings.' : 'Connect to load your logbook.') : 'Couldn’t load sightings.';
  const remove = (s: Seen, close?: () => void) => Alert.alert('Remove this sighting?', undefined, [{ text: 'Cancel', style: 'cancel', onPress: close }, { text: 'Remove', style: 'destructive', onPress: () => setFailed(!log.remove(s.id)) }]);
  const open = (p: Pick) => { setPick(p); setView('sightings'); }, bottom = { paddingBottom: inset.bottom + 24 };
  return (
    <View style={{ flex: 1, backgroundColor: c.sheet, paddingTop: 14 }}>
      <View style={{ paddingHorizontal: side }}><SheetHead title="Logbook" onDone={() => nav.goBack()} /></View>
      {note && <Note title={note} onRetry={book.failed ? () => { engine.retry(); void log.load(); } : undefined} />}
      {book.log.length > 0 && <Figures n={{ sightings: book.log.length, types: cat.types.length, airlines: cat.airlines.length, airports: cat.airports.length }} view={view} onView={(v) => { if (v === 'sightings' && view === v) setPick(null); setView(v); }} />}
      {book.log.length > 0 && view !== 'sightings' ? <ScrollView key={view} contentContainerStyle={bottom}>{view === 'types' ? <Tiles types={cat.types} missing={cat.missing} onOpen={open} /> : <Entries all={cat[view]} onOpen={open} />}</ScrollView> : <SectionList<Seen, Watch> sections={sessions} keyExtractor={(s) => s.id} stickySectionHeadersEnabled={false} initialNumToRender={8}
        refreshing={false} onRefresh={() => void log.load()} contentContainerStyle={bottom}
        ListHeaderComponent={book.log.length ? <Filter types={cat.types} entry={entry} onPick={setPick} /> : undefined}
        ListEmptyComponent={book.loading || !book.loaded ? (note ? undefined : <T soft style={{ paddingHorizontal: side, paddingTop: 24 }}>Opening logbook…</T>) : (
          <View style={{ paddingHorizontal: side, paddingTop: 24 }}><T t="title" accessibilityRole="header">No sightings yet.</T><T t="support" soft style={{ marginTop: 6 }}>Tap Spotted it when you see a plane.</T></View>
        )}
        renderSectionHeader={({ section: w }) => (
          <View accessible accessibilityRole="header" style={[styles.day, { paddingHorizontal: side }]}><T t="section">{w.day}</T><T t="caption" soft style={{ fontVariant: ['tabular-nums'] }}>{w.when}</T></View>
        )}
        renderItem={({ item }) => <Stub seen={item} side={side} marked={item.id === params?.open} onRemove={remove} />} />}
    </View>
  );
}

// The whole logbook in figures. Each one opens what it counts.
export type View4 = 'sightings' | 'types' | 'airlines' | 'airports';
function Figures({ n, view, onView }: { n: Record<View4, number>; view: View4; onView: (v: View4) => void }) {
  const c = useTheme(), { side } = useMeasures();
  return (
    <View accessibilityRole="tablist" style={[styles.figures, { marginHorizontal: side, borderColor: c.line }]}>
      {(Object.keys(n) as View4[]).map((v) => {
        const on = v === view, what = n[v] === 1 ? v.slice(0, -1) : v;
        return (
          <Pressable key={v} accessibilityRole="tab" accessibilityLabel={`${n[v]} ${what}`} accessibilityState={{ selected: on }} onPress={() => onView(v)} style={({ pressed }) => [styles.figure, { borderColor: on ? AMBER : 'transparent', opacity: pressed ? 0.6 : 1 }]}>
            <T t="heading" amber={on} style={{ fontVariant: ['tabular-nums'] }}>{n[v]}</T><T t="caption" soft={!on}>{what}</T>
          </Pressable>
        );
      })}
    </View>
  );
}
// Above the tickets: every type to choose from, or the airline or airport that was chosen, and what
// all of its sightings add up to.
function Filter({ types, entry, onPick }: { types: Entry[]; entry: Entry | null; onPick: (p: Pick | null) => void }) {
  const c = useTheme(), { side } = useMeasures(), shown = entry ? [entry, ...types.filter((t) => t !== entry)] : types; // the chosen one first, where it can be seen
  if (!entry && shown.length < 2) return null;
  return (
    <>
      <ScrollView key={entry?.key} horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 14 }} contentContainerStyle={{ paddingHorizontal: side, gap: 8 }}>
        {shown.map((e) => {
          const on = e === entry, name = e.kind === 'airport' ? e.over ?? e.name : fullName(e);
          return (
            <Pressable key={`${e.kind} ${e.key}`} accessibilityRole="button" accessibilityLabel={`${name}, ${e.n}`} accessibilityHint={on ? 'Shows all sightings' : 'Shows only these'} accessibilityState={{ selected: on }} onPress={() => onPick(on ? null : { kind: e.kind, key: e.key })}
              style={({ pressed }) => [styles.type, { backgroundColor: on ? AMBER : c.fill, opacity: pressed ? 0.7 : 1 }]}><T t="label" style={{ color: on ? ON_AMBER : c.ink }}>{name}</T><T t="label" style={{ color: on ? ON_AMBER : AMBER, fontVariant: ['tabular-nums'] }}>{e.n}</T></Pressable>
          );
        })}
      </ScrollView>
      {entry && <T t="caption" soft accessibilityLiveRegion="polite" style={{ paddingHorizontal: side, marginTop: 12 }}>{summary(entry)}</T>}
    </>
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
  figures: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: StyleSheet.hairlineWidth },
  figure: { flexGrow: 1, minHeight: 60, paddingTop: 4, paddingBottom: 8, paddingRight: 10, borderBottomWidth: 2 },
  type: { minHeight: 44, paddingHorizontal: 14, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
  day: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12, paddingTop: 26, paddingBottom: 10 },
  remove: { width: 92, borderRadius: 16, borderCurve: 'continuous', backgroundColor: '#B3261E', alignItems: 'center', justifyContent: 'center' },
});
