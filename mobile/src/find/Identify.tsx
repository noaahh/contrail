import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEngine, useLocation, useSession } from '../state/session';
import { useSettings } from '../state/settings';
import { label } from '../lib/place';
import { verified, type Plane } from '../passes/cue';
import { at, moving } from '../passes/words';
import { choose } from '../screens/Place';
import type { Sky } from '../sky/useSky';
import { Btn, Glass, Line, T } from '../ui/kit';
import { AMBER } from '../ui/theme';
import { besideWords } from './match';
import { useIdentify } from './useIdentify';
import { usePose } from './usePose';

// The other way round from Find: point at a plane, and read which one it is likely to be. Mounted
// only while it is used, so the sensors and the screen kept on end with it. No taps here: nothing is
// confirmed. `number` draws the row's number beside its plane in the sky.
export function Identify({ sky, onPick, onDone, onMap, onAllow, number }: { sky: Sky; onAllow: () => void; onPick: (id: string) => void; onDone: () => void; onMap?: () => void; number: (id: string, n: ReactNode) => ReactNode }) {
  const { location, config } = useSession(), e = useEngine(), { where, access } = useLocation(), { correction } = useSettings(), inset = useSafeAreaInsets();
  const pose = usePose(correction), allowed = access.status === 'granted', feed = e.feed.state === 'live';
  const seen = useIdentify({ sky, pose, on: allowed && feed, loading: !verified(e.hills), onIdle: onDone });
  useEffect(() => { location.setPrecise(true); return () => location.setPrecise(false); }, []);
  useEffect(() => { activateKeepAwakeAsync('identify').catch(() => {}); return () => { deactivateKeepAwake('identify').catch(() => {}); }; }, []);

  const planes = new Map<string, Plane>([...e.passes, ...e.others].map((p) => [p.id, p]));
  const found = seen.state === 'on' && feed ? seen.off.flatMap((o) => { const p = planes.get(o.id); return p ? [{ p, o }] : []; }) : [], rows = found.slice(0, 3);
  const words = (x: (typeof found)[number], of: typeof found) => besideWords(x.o, of.filter((y) => y !== x).map((y) => y.o), moving(x.p.motion)), likely = seen.kind === 'likely' && found[0];
  let title = 'Point at the plane', line: string | null = 'Hold steady to see likely matches.', map = false;
  if (!feed) { title = 'Updates delayed'; line = 'Matches come back with the feed.'; }
  else if (!allowed) { title = 'Compass off'; line = 'Choose a plane on the map.'; map = true; }
  else if (seen.state === 'unsure') { title = 'Compass uncertain'; line = 'Step away from metal, or choose a plane on the map.'; map = true; }
  else if (seen.state === 'raise') { title = 'Raise your phone'; line = 'Point the back toward the plane.'; }
  else if (likely) { title = `Likely ${likely.p.name}`; line = at(likely.p.now); if (moving(likely.p.motion)) line = `${moving(likely.p.motion)} · ${line.split(' · ')[1] ?? 'overhead'}`; }
  else if (rows.length) { title = rows.length > 1 ? 'Which plane?' : 'Maybe this one'; line = null; }
  else if (seen.state === 'on' && seen.kind === 'none') { title = 'No match yet'; line = 'Sweep slowly or check the map.'; map = true; }
  // Once per answer: how many, and which comes first.
  const news = likely ? `${title}. ${line}` : rows.length ? `${found.length === 1 ? 'One plane' : `${found.length} planes`}. ${rows.map((r) => r.p.name).join(', ')}.` : seen.kind === 'none' || map ? `${title}. ${line}` : null;
  useEffect(() => { if (news) AccessibilityInfo.announceForAccessibility(news); }, [seen]);
  const place = label(where, config.location).short.split(' · ')[0];
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {!likely && rows.length > 1 && rows.map((r, i) => number(r.p.id, <T t="label" amber>{i + 1}</T>))}
      <View style={{ position: 'absolute', top: inset.top + 8, left: 16, right: 16, alignItems: 'center' }} pointerEvents="none">
        <Glass solid={e.sunAlt > 6} style={styles.pill}><T t="label">{place} · Identify</T></Glass>
      </View>
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: inset.bottom + 12 }} pointerEvents="box-none">
        <Glass solid={e.sunAlt > 6} style={{ borderRadius: 26, borderCurve: 'continuous', padding: 16 }}>
          <T t="heading" accessibilityRole="header">{title}</T>
          {line && <T t="support" soft style={{ marginTop: 4 }}>{line}</T>}
          {!likely && rows.length > 0 && (
            <View style={{ marginTop: 10 }}>
              {rows.map((r, i) => (
                <Pressable key={r.p.id} accessibilityRole="button" onPress={() => onPick(r.p.id)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                  <Line />
                  <View style={styles.row}>
                    {rows.length > 1 && <T t="label" amber>{i + 1}</T>}
                    <T t="support" style={{ flexShrink: 1 }}>{r.p.name}</T><T t="support" soft style={{ flex: 1 }}>{words(r, rows)}</T>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: likely || !rows.length ? 16 : 0 }}>
            <Btn title="Done" onPress={onDone} style={{ flex: 1 }} />
            {!allowed && (access.status === 'unknown' ? <Btn title="Follow phone" onPress={onAllow} style={{ flex: 1 }} /> : <Btn title="Open Settings" onPress={() => void Linking.openSettings()} style={{ flex: 1 }} />)}
            {likely && <Btn primary title="Show plane" onPress={() => onPick(likely.p.id)} style={{ flex: 1 }} />}
            {!likely && found.length > 3 && <Btn title="All nearby" onPress={() => choose('All nearby', found.map((x) => [x.p.name, words(x, found)].filter(Boolean).join(' · ')), (i) => onPick(found[i].p.id))} style={{ flex: 1 }} />}
            {map && onMap && <Btn title="Map" onPress={onMap} style={{ flex: 1 }} />}
          </View>
        </Glass>
      </View>
    </View>
  );
}
export const numberBadge = { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: AMBER, backgroundColor: '#0A0E18B0', alignItems: 'center', justifyContent: 'center' } as const;
const styles = StyleSheet.create({
  pill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 16, justifyContent: 'center' },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
