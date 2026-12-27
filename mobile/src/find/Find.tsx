import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Linking, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngine, useLocation, useSession } from '../state/session';
import { useSettings } from '../state/settings';
import type { useSpot } from '../state/useSpot';
import { label } from '../lib/place';
import { cueOf, type Plane } from '../passes/cue';
import { inTime, overhead } from '../passes/words';
import type { Sky } from '../sky/useSky';
import { Btn, Glass, T, TextBtn } from '../ui/kit';
import { staticView, useFind } from './useFind';
import { usePose } from './usePose';
import { findPill, findWords, spoken, type Follow } from './words';

// Pointing the phone at one plane. Mounted only while it is used: the sensors, the screen kept on
// and the closest location reading all end with it.
export function Find({ sky, plane, guided, compass, hand, spot, size, onFollow, onAllow, onDone }: {
  sky: Sky; plane: Plane;
  guided: boolean;            // this place allows directions
  compass: boolean;           // not switched off; otherwise words only
  hand: boolean; onFollow: () => void; // looked around by hand; back to the phone
  onAllow: () => void;        // iOS was never asked for true north
  spot: ReturnType<typeof useSpot>; size: { width: number; height: number }; onDone: () => void;
}) {
  const { location, config } = useSession(), { feed, hills, now } = useEngine(), { access, where } = useLocation();
  const { correction, taps, landmarks } = useSettings(), inset = useSafeAreaInsets(), [opaque, setOpaque] = useState(false);
  const pose = usePose(correction), said = cueOf(plane, { now, feed, hills }), done = spot.state === 'undo';
  const allowed = compass && access.status === 'granted' && guided;
  const { way, shine } = useFind({ sky, pose, said, on: allowed && !hand, taps, lowered: done || !guided });
  const follow: Follow = !compass || !guided ? 'words' : access.status !== 'granted' ? 'off' : hand ? 'hand' : way.follow;
  const words = findWords({ plane, said, cue: way.cue, follow, now, landmarks: where.place.kind === 'home' ? landmarks : [] });
  const target = said.aim === 'opening' ? plane.opening : said.aim === 'live' ? plane.now : null;

  useEffect(() => {
    location.setPrecise(true);
    return () => location.setPrecise(false);
  }, []);
  const awake = follow === 'phone' && !done;
  useEffect(() => { if (!awake) return; activateKeepAwakeAsync('find').catch(() => {}); return () => { deactivateKeepAwake('find').catch(() => {}); }; }, [awake]);
  // Words only: the sky stands still with the plane in the middle, moved now and then.
  const fixed = follow === 'words' || follow === 'off', at = target && `${Math.round(target.bearing / 4)} ${Math.round(target.elevation / 4)}`;
  useEffect(() => { if (fixed && !hand && target) sky.flyTo(staticView(target.bearing, target.elevation, size.width, size.height)); }, [fixed, hand, at]);
  // For VoiceOver, the way in degrees; only when it changes, and never over the last one.
  const saidLast = useRef(0);
  useEffect(() => {
    if (!words.guiding || done) return;
    const s = spoken(way.cue, way.right, way.up, plane), wait = Math.max(0, saidLast.current + 1500 - Date.now());
    if (!s) return;
    const timer = setTimeout(() => { saidLast.current = Date.now(); AccessibilityInfo.announceForAccessibility(s); }, wait);
    return () => clearTimeout(timer);
  }, [way, words.guiding, done]);

  // Daylight washes glass out: solid panels while it is bright.
  const { sunAlt } = useEngine();
  useEffect(() => setOpaque(sunAlt > 6), [sunAlt > 6]);
  const dim = useAnimatedStyle(() => ({ opacity: shine.value })), place = label(where, config.location).short.split(' · ')[0];
  const opening = said.aim === 'opening' && plane.opening ? `Starts here ${inTime(plane.opening.at - now)}` : null;
  const locked = way.cue === 'locked' && follow === 'phone';
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[{ position: 'absolute', top: inset.top + 8, left: 16, right: 16, alignItems: 'center' }, dim]} pointerEvents="none">
        <Glass solid={opaque} style={styles.pill}><T t="label" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>{findPill(place, plane, said, now)}</T></Glass>
      </Animated.View>
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: inset.bottom + 12 }} pointerEvents="box-none">
        {hand && allowed && <Btn small icon="location.north.fill" title="Follow phone" onPress={onFollow} style={styles.follow} />}
        <Glass solid={opaque} style={{ borderRadius: 26, borderCurve: 'continuous', padding: 16 }}>
          <T t="heading" accessibilityRole="header" accessibilityLiveRegion="polite">{done ? 'Spotted' : words.title}</T>
          <T t="support" soft style={{ marginTop: 4 }}>
            {spot.failed ? 'Couldn’t save. Try again.' : done ? (spot.waiting ? 'Saved on this phone. Will sync when connected.' : `${plane.name} is in your logbook.`) : opening && words.guiding && way.cue !== 'watch' && !(target && overhead(target)) ? `${words.line} · ${opening.toLowerCase()}` : words.line}
          </T>
          {words.settings && (access.status === 'unknown' ? <TextBtn title="Follow phone" onPress={onAllow} /> : <TextBtn title="Open Settings" onPress={() => void Linking.openSettings()} />)}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <Btn title={words.back ? 'Back to sky' : 'Done'} onPress={onDone} style={{ minWidth: 88 }} />
            <Btn primary={spot.state !== 'already'} disabled={spot.state === 'already'} icon={spot.state === 'none' ? 'checkmark' : undefined} title={spot.title} onPress={spot.press} style={{ flex: 1 }} hint={locked ? 'You are pointing at it' : undefined} />
          </View>
        </Glass>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  pill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, justifyContent: 'center', maxWidth: '100%' },
  follow: { alignSelf: 'center', marginBottom: 12, paddingHorizontal: 18, borderRadius: 22, backgroundColor: '#0A0E18D6' },
});
