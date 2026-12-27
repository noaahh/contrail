import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { factsOf, type Visits } from '../lib/flight';
import type { Plane } from '../passes/cue';
import { routeLine } from '../passes/words';
import { useEngine, useLog, useSession } from '../state/session';
import type { Photo } from '../state/usePhoto';
import { Btn, Icon, Line, T } from '../ui/kit';
import { useTheme } from '../ui/theme';

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;
const TEXT = 180, SMALL = { width: 80, height: 48 };

// The chosen plane's name and route with its photo beside them, as one way into Flight data. The
// photo gives way when the text needs the room.
export function PlaneHead({ plane, photo, beside, onPress }: { plane: Plane; photo: Photo; beside: number; onPress: () => void }) {
  const c = useTheme(), { width, fontScale } = useWindowDimensions(), route = routeLine(plane);
  const fits = fontScale < 1.3 && width - 40 - beside - SMALL.width - 12 >= TEXT; // from 1.3 on the name needs the room more: iOS's largest ordinary size, and the accessibility sizes
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${plane.name}, ${route}, Flight data`} onPress={onPress} style={({ pressed }) => [styles.head, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={{ flex: 1 }}>
        <View style={styles.name}><T t="heading" style={{ flexShrink: 1 }}>{plane.name}</T><Icon name="chevron.right" size={14} color={c.soft} /></View>
        <T t="support" soft style={{ marginTop: 6 }}>{route}</T>
      </View>
      {fits && photo.small && (
        <View {...hidden} style={[styles.small, { backgroundColor: c.fill }]}>
          {photo.small === 'photo' && photo.uri ? <Image source={{ uri: photo.uri }} resizeMode="cover" onError={photo.broken} style={StyleSheet.absoluteFill} /> : <Icon name="airplane" size={18} color={c.soft} />}
        </View>
      )}
    </Pressable>
  );
}

// The large sheet of the chosen plane.
export function FlightData({ plane, photo }: { plane: Plane; photo: Photo }) {
  const c = useTheme(), { api } = useSession(), e = useEngine(), book = useLog(), inset = useSafeAreaInsets(), [visits, setVisits] = useState<Visits>(null);
  useEffect(() => {
    let on = true;
    setVisits(null);
    api.readProfile(plane.hex).then((r: any) => { if (on) setVisits(Number.isFinite(r?.visits?.count) ? r.visits : 'failed'); }).catch(() => { if (on) setVisits('failed'); });
    return () => { on = false; };
  }, [plane.hex]);
  const groups = factsOf(plane, { feed: e.feed, now: e.now, book, visits, home: e.at.atHome });
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: inset.bottom + 60 }}>
      <T t="support" soft>{routeLine(plane)}</T>
      {photo.large === 'none' ? <T t="caption" soft style={{ marginTop: 16 }}>No photo of this aircraft.</T> : photo.large && (
        <View style={{ marginTop: 16 }}>
          <View style={[styles.large, { backgroundColor: c.fill }]}>
            {photo.large === 'photo' && photo.uri ? <Image accessible accessibilityRole="image" accessibilityLabel={`Photo of ${plane.registration ?? plane.name}`} source={{ uri: photo.uri }} resizeMode="contain" onError={photo.broken} style={StyleSheet.absoluteFill} />
              : photo.large === 'retry' ? <Btn small title="Retry photo" onPress={photo.load} style={{ paddingHorizontal: 18 }} />
                : <View {...hidden}><Icon name="airplane" size={28} color={c.soft} /></View>}
          </View>
          {photo.host && <T t="caption" soft style={{ marginTop: 4 }}>Image via {photo.host}</T>}
        </View>
      )}
      {groups.map((g) => (
        <View key={g.title} style={{ marginTop: 24 }}>
          <T t="label" soft accessibilityRole="header" style={{ marginBottom: 4 }}>{[g.title, g.note].filter(Boolean).join(' · ')}</T>
          {g.facts.map(([k, v]) => (
            <View key={k} accessible accessibilityLabel={`${k}, ${v}`}>
              <View style={styles.fact}><T t="support" soft>{k}</T><T t="support" style={styles.value}>{v}</T></View>
              <Line />
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  head: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 56 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  small: { ...SMALL, borderRadius: 10, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  large: { width: '100%', aspectRatio: 2, borderRadius: 16, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fact: { minHeight: 44, paddingVertical: 10, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 },
  value: { flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
