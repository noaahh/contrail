import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Image, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { aircraftOf, historyOf, readingsOf, routeOf, skyOf, type Fresh, type From, type RouteView, type Visits } from '../lib/flight';
import type { Plane } from '../passes/cue';
import { routeLine } from '../passes/words';
import { useEngine, useLog, useSession } from '../state/session';
import type { Photo } from '../state/usePhoto';
import { SkyPlot } from './SkyPlot';
import { Btn, Icon, T } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';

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

// The numbers last known to be true. Once there is no fresh news of the plane they stand still.
export function useLast(plane: Plane | null, live: boolean): Plane | null {
  const last = useRef<Plane | null>(null);
  if (!plane) last.current = null;
  else if (live || last.current?.id !== plane.id) last.current = plane;
  return last.current;
}

// The large sheet of the chosen plane. last: useLast of it. sure, steady: see skyOf. actions stay
// at the bottom, or end the page when the text leaves too little room above them.
export function FlightData({ plane, last, photo, fresh, from, sure, steady, still, actions }: {
  plane: Plane; last: Plane; photo: Photo; fresh: Fresh; from: From; sure: boolean; steady: boolean; still: boolean; actions: ReactNode;
}) {
  const c = useTheme(), { api } = useSession(), e = useEngine(), book = useLog(), inset = useSafeAreaInsets(), [visits, setVisits] = useState<Visits>(null);
  const [room, setRoom] = useState(0), [foot, setFoot] = useState(0), [away, setAway] = useState(false), live = fresh.state === 'live', gone = fresh.state === 'lost' || fresh.state === 'offline';
  useEffect(() => {
    let on = true;
    setVisits(null);
    api.readProfile(plane.hex).then((r: any) => { if (on) setVisits(Number.isFinite(r?.visits?.count) ? r.visits : 'failed'); }).catch(() => { if (on) setVisits('failed'); });
    return () => { on = false; };
  }, [plane.hex]);
  useEffect(() => { if (gone) AccessibilityInfo.announceForAccessibility(fresh.word.replace(' · ', ', ')); }, [gone]);
  const craft = aircraftOf(plane), past = historyOf(plane, { now: e.now, book, visits }), inline = room > 0 && room - foot < 240;
  const bottom = <View style={[styles.foot, { borderTopColor: c.line, paddingBottom: inset.bottom + 12 }, inline && { marginHorizontal: -20 }]} onLayout={(ev) => setFoot(ev.nativeEvent.layout.height)}>{actions}</View>;
  return (
    <View style={{ flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }} onLayout={(ev) => setRoom(ev.nativeEvent.layout.height)}>
      {/* A photo that comes late moves nothing you are looking at: past the top, what is on screen
          stays put (browsers do that by themselves). At the top it makes its own room, slowly. */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: inline ? 0 : 24 }} scrollEventThrottle={32}
        onScroll={(ev) => setAway(ev.nativeEvent.contentOffset.y > 4)} maintainVisibleContentPosition={away ? { minIndexForVisible: 1 } : undefined}>
        <TopPhoto key={plane.id} plane={plane} photo={photo} ease={!away && !still} />
        <SkyPlot view={skyOf(last, fresh, { from, sure, steady })} elevation={last.now.elevation} fresh={fresh} still={still} />
        <Readings plane={last} />
        <Route view={routeOf(plane, live)} still={still} />
        {(craft.registration || craft.line) && (
          <Section title="Aircraft">
            {craft.registration && <View accessible accessibilityLabel={`Registration, ${craft.registration}`} style={[styles.apart, { marginTop: 12 }]}><T t="title" style={{ letterSpacing: 0.6 }}>{craft.registration}</T><T t="caption" soft>Registration</T></View>}
            {craft.line && <T style={{ marginTop: 6 }}>{craft.line}</T>}
          </Section>
        )}
        <Section title="Your history">
          {([['book.closed', 'Last sighting', past.sighting], ['house', 'Recorded over home', past.visits]] as const).map(([icon, name, value]) => (
            <View key={name} accessible accessibilityLabel={`${name}, ${value}`} style={styles.past}>
              <Icon name={icon} size={21} color={c.soft} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}><T t="caption" soft>{name}</T><T t="support" style={{ marginTop: 2 }}>{value}</T></View>
            </View>
          ))}
        </Section>
        {inline && bottom}
      </ScrollView>
      {!inline && bottom}
    </View>
  );
}

// Its place is there as soon as there is an address, and stays until another plane is chosen.
function TopPhoto({ plane, photo, ease }: { plane: Plane; photo: Photo; ease: boolean }) {
  const c = useTheme(), early = useRef(!!photo.large), had = useRef(false);
  if (photo.large) had.current = true;
  const show = photo.large ?? (had.current ? 'still' : null);
  return (
    <View collapsable={false}>
      {show && (
        <Grow slow={!early.current && ease}>
          <View style={[styles.large, { backgroundColor: c.fill }]}>
            {show === 'photo' && photo.uri ? <Image accessible accessibilityRole="image" accessibilityLabel={`Photo of ${plane.registration ?? plane.name}`} source={{ uri: photo.uri }} resizeMode="contain" onError={photo.broken} style={StyleSheet.absoluteFill} />
              : show === 'retry' ? <Btn small title="Retry photo" onPress={photo.load} style={{ paddingHorizontal: 18 }} />
                : <View {...hidden}><Icon name="airplane" size={28} color={c.soft} /></View>}
          </View>
          {photo.host && <T t="caption" soft style={{ marginTop: 4 }}>Image via {photo.host}</T>}
        </Grow>
      )}
    </View>
  );
}
function Grow({ slow, children }: { slow: boolean; children: ReactNode }) {
  const { width, fontScale } = useWindowDimensions(), high = useSharedValue(slow ? 0 : -1); // -1: as high as it is
  useEffect(() => { if (slow) high.value = withTiming((width - 40) / 2 + 22 + 18 * fontScale, { duration: 300 }, (done) => { 'worklet'; if (done) high.value = -1; }); }, []);
  const slot = useAnimatedStyle(() => ({ height: high.value < 0 ? 'auto' : high.value }));
  return <Animated.View style={[{ overflow: 'hidden', paddingBottom: 18 }, slot]}>{children}</Animated.View>;
}

function Section({ title, tag, children }: { title: string; tag?: ReactNode; children?: ReactNode }) {
  return <View style={[styles.section, { borderTopColor: useTheme().line }]}><View style={styles.apart}><T t="section" accessibilityRole="header">{title}</T>{tag}</View>{children}</View>;
}

// Three beside each other, or below each other when the numbers and their units need the room.
const ROOM = 276; // of the widest three in ordinary text, without the space between them
function Readings({ plane }: { plane: Plane }) {
  const c = useTheme(), { width, fontScale } = useWindowDimensions(), stacked = ROOM * fontScale + 48 > width - 40;
  return (
    <View style={[{ marginTop: 18, marginBottom: 22 }, !stacked && { flexDirection: 'row' }]}>
      {readingsOf(plane).map((r, i) => (
        <View key={i} accessible accessibilityLabel={r.said} style={stacked ? [styles.apart, styles.reading] : [{ flexGrow: 1 }, i > 0 && [styles.beside, { borderLeftColor: c.line }], i < 2 && { paddingRight: 12 }]}>
          <T t="caption" soft>{r.label}</T>
          <View style={styles.value}>
            {r.arrow && <Icon name={`arrow.${r.arrow}`} size={Math.round(16 * fontScale)} color={AMBER} style={{ alignSelf: 'center' }} />}
            {r.value ? <T style={styles.number}>{r.value}</T> : <T t="support" style={{ lineHeight: 27 }}>Unavailable</T>}
            {r.unit && <T t="caption" soft>{r.unit}</T>}
          </View>
        </View>
      ))}
    </View>
  );
}

function Route({ view: v, still }: { view: RouteView; still: boolean }) {
  const { fontScale } = useWindowDimensions(), tight = fontScale >= 1.3, note = v.progress != null && <T t="caption" soft>Estimated progress</T>;
  const name = ({ code, city }: { code: string; city: string | null }) => (city ? `${city}, ${code}` : code);
  const said = [v.title, v.tag && ', by callsign', '. ', v.ends ? `${name(v.ends[0])}, to ${name(v.ends[1])}.` : v.line, v.why && `. ${v.why}`, v.progress != null && ' Estimated progress on the way.'].filter(Boolean).join('');
  return (
    <View accessible accessibilityLabel={said}>
      <Section title={v.title} tag={v.tag && <T t="caption" soft={v.tag === 'plain'} amber={v.tag === 'doubt'}>By callsign</T>}>
        {v.ends && (
          <>
            <View style={styles.track}><T style={styles.code}>{v.ends[0].code}</T>{v.progress != null ? <Rail at={v.progress} still={still} /> : <View style={{ flex: 1 }} />}<T style={styles.code}>{v.ends[1].code}</T></View>
            <View style={styles.cities}><T t="support" soft style={{ flex: 1 }}>{v.ends[0].city}</T>{!tight && note}<T t="support" soft style={{ flex: 1, textAlign: 'right' }}>{v.ends[1].city}</T></View>
            {tight && note}
          </>
        )}
        {v.line && <T t="support" soft={!v.why} style={styles.line}>{v.line}</T>}
        {v.why && <T t="support" soft style={styles.line}>{v.why}</T>}
      </Section>
    </View>
  );
}
function Rail({ at, still }: { at: number; still: boolean }) {
  const c = useTheme(), v = useSharedValue(at);
  useEffect(() => { v.value = still ? at : withTiming(at, { duration: 300 }); }, [at, still]);
  const done = useAnimatedStyle(() => ({ width: `${v.value * 100}%` })), plane = useAnimatedStyle(() => ({ left: `${v.value * 100}%` }));
  return (
    <View style={[styles.rail, { backgroundColor: c.line }]}>
      <Animated.View style={[{ height: 2, backgroundColor: AMBER }, done]} />
      <Animated.View style={[styles.on, { backgroundColor: c.sheet }, plane]}><Icon name="airplane" size={20} color={AMBER} style={Platform.OS === 'web' && { transform: [{ rotate: '90deg' }] }} /></Animated.View>
    </View>
  );
}
const styles = StyleSheet.create({
  head: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 56 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  small: { ...SMALL, borderRadius: 10, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  large: { width: '100%', aspectRatio: 2, borderRadius: 16, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  foot: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 20, paddingTop: 12 },
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 18 },
  apart: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 },
  reading: { paddingVertical: 6 },
  beside: { borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: 12 },
  value: { flexDirection: 'row', alignItems: 'baseline', gap: 4, marginVertical: 3 },
  number: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 21, lineHeight: 27, fontVariant: ['tabular-nums'] },
  track: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 13 },
  code: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 25, lineHeight: 30 },
  cities: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 2 },
  rail: { flex: 1, height: 2 },
  on: { position: 'absolute', top: -10, width: 26, height: 22, marginLeft: -13, alignItems: 'center', justifyContent: 'center' },
  line: { marginTop: 8, lineHeight: 21 },
  past: { flexDirection: 'row', alignItems: 'flex-start', gap: 13, marginTop: 16 },
});
