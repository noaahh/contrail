import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { memo, useMemo, useState } from 'react';
import { Alert, Pressable, SectionList, StyleSheet, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngine, useLog, useSession } from '../state/session';
import { counts, sessionsOf, type Seen } from '../lib/sessions';
import { Btn, Line, SheetHead, T, TextBtn } from '../ui/kit';
import { useTheme } from '../ui/theme';
import type { Routes } from './Sky';

// Every plane you marked, by watching session. Rows open in place; what is on this phone shows
// whatever the server is doing.
export function Logbook() {
  const nav = useNavigation<NativeStackNavigationProp<Routes>>(), { params } = useRoute<RouteProp<Routes, 'Logbook'>>(), { log, config, clock, engine } = useSession(), book = useLog(), { feed, network } = useEngine();
  const c = useTheme(), inset = useSafeAreaInsets(), [open, setOpen] = useState<string | null>(params?.open ?? null), [failed, setFailed] = useState(false);
  const sessions = useMemo(() => sessionsOf(book.log, book.waiting, config.location, clock.now()), [book.log, book.waiting]), sum = useMemo(() => counts(book.log), [book.log]);
  const offline = !network || feed.state === 'offline', keep = (ok: boolean) => setFailed(!ok);
  const note = failed ? 'Couldn’t save. Try again.' : !book.failed ? null : offline ? (book.loaded ? 'Offline · showing saved sightings.' : 'Connect to load your logbook.') : 'Couldn’t load sightings.';

  const remove = (s: Seen, close?: () => void) => Alert.alert('Remove this sighting?', undefined, [{ text: 'Cancel', style: 'cancel', onPress: close }, { text: 'Remove', style: 'destructive', onPress: () => keep(log.remove(s.id)) }]);
  const removePlace = (s: Seen) => Alert.alert('Remove this place?', 'The sighting will stay in your logbook.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => keep(log.removePlace(s.id)) }]);
  const showPlace = (s: Seen) => { if (s.place?.kind === 'away') nav.navigate('SeenHere', { lat: s.place.lat, lon: s.place.lon, when: s.time }); };
  return (
    <View style={{ flex: 1, backgroundColor: c.sheet, paddingTop: 14 }}>
      <View style={{ paddingHorizontal: 20 }}><SheetHead title="Logbook" onDone={() => nav.goBack()} />{book.log.length > 0 && <T t="support" soft style={{ marginTop: -8, marginBottom: 4 }}>{sum.line}</T>}</View>
      {note && (
        <View style={styles.note} accessibilityLiveRegion="polite">
          <T t="support" style={{ flex: 1 }}>{note}</T>
          {book.failed && <TextBtn title="Retry" onPress={() => { engine.retry(); void log.load(); }} />}
        </View>
      )}
      <SectionList sections={sessions} keyExtractor={(s) => s.id} extraData={open} stickySectionHeadersEnabled={false} initialNumToRender={12}
        refreshing={false} onRefresh={() => void log.load()} contentContainerStyle={{ paddingBottom: inset.bottom + 24 }}
        ListHeaderComponent={sum.most ? <T t="caption" soft style={{ paddingHorizontal: 20 }}>{sum.most}</T> : undefined}
        ListEmptyComponent={book.loading || !book.loaded ? (note ? undefined : <T soft style={styles.empty}>Opening logbook…</T>) : (
          <View style={styles.empty}><T>No sightings yet.</T><T t="support" soft style={{ marginTop: 4 }}>Tap Spotted it when you see a plane.</T></View>
        )}
        ListFooterComponent={book.log.length ? <T t="caption" soft style={{ margin: 20 }}>Your server saves sightings from every place. Away locations are rounded to about 100 m.</T> : undefined}
        renderSectionHeader={({ section }) => (
          <View style={{ paddingHorizontal: 20, paddingTop: 24 }}>
            <T t="action" accessibilityRole="header" style={{ fontFamily: 'SpaceGrotesk_600SemiBold' }}>{section.title}</T><T t="caption" soft style={{ marginTop: 4 }}>{section.where}</T>
          </View>
        )}
        renderItem={({ item }) => (
          <Row seen={item} open={open === item.id} onPress={() => setOpen(open === item.id ? null : item.id)} onRemove={remove} onRemovePlace={removePlace} onShow={showPlace} />
        )} />
    </View>
  );
}

const Row = memo(function Row({ seen: s, open, onPress, onRemove, onRemovePlace, onShow }: { onShow: (s: Seen) => void;
  seen: Seen; open: boolean; onPress: () => void; onRemove: (s: Seen, close?: () => void) => void; onRemovePlace: (s: Seen) => void;
}) {
  const c = useTheme(), away = s.place?.kind === 'away';
  return (
    <Swipeable friction={1.5} overshootRight={false} rightThreshold={44} renderRightActions={(_p, _t, m) => (
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${s.name}`} onPress={() => onRemove(s, m.close)} style={styles.remove}><T t="label" style={{ color: '#fff' }}>Remove</T></Pressable>
    )}>
      <View style={{ backgroundColor: c.sheet, paddingHorizontal: 20 }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} accessibilityActions={[{ name: 'remove', label: 'Remove' }]} onAccessibilityAction={() => onRemove(s)}
          style={({ pressed }) => [{ minHeight: 88, paddingVertical: 12, justifyContent: 'center', opacity: pressed ? 0.7 : 1 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12 }}><T t="row" style={{ flex: 1, fontSize: 18 }}>{s.name}</T><T t="support" style={{ fontVariant: ['tabular-nums'] }}>{s.time}</T></View>
          <T t="support" soft style={{ marginTop: 4 }}>{s.line}</T>
          <T t="caption" soft style={{ marginTop: 4 }}>{s.where}</T>
          {s.waiting && <T t="caption" amber style={{ marginTop: 4 }}>Waiting to sync</T>}
        </Pressable>
        {open && (
          <View style={{ paddingBottom: 12, marginTop: -4 }}>
            {!!s.detail && <T t="support" soft>{s.detail}</T>}
            {s.place && <T t="caption" soft style={{ marginTop: 4 }}>{away ? 'Approximate location · rounded to about 100 m' : 'Seen at home'}</T>}
            {s.place && (
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                {away && <Btn small title="Show on map" onPress={() => onShow(s)} style={{ flex: 1 }} />}
                <Btn small title="Remove place" onPress={() => onRemovePlace(s)} style={{ flex: 1 }} />
              </View>
            )}
          </View>
        )}
        <Line />
      </View>
    </Swipeable>
  );
}, (a, b) => a.seen === b.seen && a.open === b.open);

const styles = StyleSheet.create({
  note: { paddingHorizontal: 20, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  empty: { paddingHorizontal: 20, paddingTop: 24 },
  remove: { width: 96, backgroundColor: '#B3261E', alignItems: 'center', justifyContent: 'center' },
});
