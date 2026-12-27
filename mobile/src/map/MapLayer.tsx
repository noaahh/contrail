import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { choose } from '../screens/Place';
import { Glass, Icon, T, TextBtn, useReduced } from '../ui/kit';
import { readBasemap, UNKNOWN, type Basemap } from './basemap';
import type { CanvasProps, MapHandle, Streets } from './Canvas';
import type { MapView } from './mercator';
import { PlainMap } from './PlainMap';
import { StreetMap } from './streets';

// The map as every screen uses it: the overlay at once on a plain ground, the streets under it when
// they are there, whom to thank for them, and what to do when they are not.
const GIVE_UP_MS = 15000;
const known = new Map<string, Basemap>();

export function MapLayer({ ref, style, dark, phase, frame, start, overlay, quiet = false, onView, onTap, children }: {
  ref?: Ref<MapHandle>; style: { style?: string | null; darkStyle?: string | null } | null; dark: boolean; phase: keyof typeof GROUND; children?: ReactNode; quiet?: boolean;
} & Pick<CanvasProps, 'frame' | 'start' | 'overlay' | 'onView' | 'onTap'>) {
  const want = (dark && style?.darkStyle) || style?.style || null, url = StreetMap && want;
  const { motion } = useReduced(), [streets, setStreets] = useState<Streets>('loading'), [turn, setTurn] = useState(0), [basemap, setBasemap] = useState<Basemap | null>(url ? known.get(url) ?? null : null);
  // aim: where it was last sent, which it may still be on its way to when the streets take over.
  const view = useRef(start), aim = useRef<MapView | null>(null), plain = useRef<MapHandle>(null), real = useRef<MapHandle>(null), ready = !!url && streets === 'ready';
  useImperativeHandle(ref, () => ({ fly(to) { aim.current = to; (ready ? real : plain).current?.fly(to); } }), [ready]);
  useEffect(() => {
    if (!url) return;
    let on = true;
    const had = known.get(url);
    if (had) setBasemap(had);
    // Without an answer the streets may still come from MapLibre's own cache.
    else readBasemap(url).then((b) => { known.set(url, b); return b; }, () => UNKNOWN).then((b) => { if (on) setBasemap(b); });
    return () => { on = false; };
  }, [url, turn]);
  useEffect(() => { if (!url || streets !== 'loading') return; const t = setTimeout(() => setStreets('failed'), GIVE_UP_MS); return () => clearTimeout(t); }, [url, streets, turn]);
  // The streets take over where the plain map was left.
  useEffect(() => { if (ready) real.current?.fly(aim.current ?? view.current); }, [ready]);
  // More or less of the map is covered now: its middle stays the middle.
  useEffect(() => { if (ready) real.current?.fly(aim.current ?? view.current); }, [frame.bottom, frame.top]);
  const heard = (v: MapView, byHand: boolean) => { view.current = v; if (byHand) aim.current = null; onView(v, byHand); };
  const shared = { basemap: basemap ?? UNKNOWN, ground: GROUND[phase], frame, overlay, still: motion, quiet, onTap };
  return (
    <>
      {StreetMap && url && basemap && streets !== 'failed' && (
        <View style={StyleSheet.absoluteFill} pointerEvents={ready ? 'auto' : 'none'}>
          <StreetMap {...shared} key={turn} ref={real} url={url} start={view.current} onView={(v, h) => { if (ready) heard(v, h); }} onStreets={setStreets} />
        </View>
      )}
      {!ready && <PlainMap {...shared} ref={plain} url={null} start={view.current} onView={heard} onStreets={() => {}} />}
      <View style={{ position: 'absolute', right: 12, left: 72, bottom: frame.bottom + 8, alignItems: 'flex-end', gap: 8 }} pointerEvents="box-none">
        {children}
        {want && !StreetMap && <Glass style={styles.strip}><T t="caption">Streets unavailable</T></Glass>}
        {url && streets === 'loading' && <Glass style={styles.strip}><T t="caption">Loading map…</T></Glass>}
        {url && streets === 'failed' && <Glass style={styles.strip}><T t="caption">Streets unavailable</T><TextBtn title="Retry" onPress={() => { setStreets('loading'); setTurn(turn + 1); }} style={{ marginVertical: -8 }} /></Glass>}
        {ready && <Credits of={shared.basemap.credits} />}
      </View>
    </>
  );
}
export const GROUND = { day: '#DFE3EA', golden: '#D9DBE0', dusk: '#1D2433', night: '#141A26' };
function Credits({ of }: { of: Basemap['credits'] }) {
  const linked = of.filter((c) => c.url);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Map data ${of.map((c) => c.text).join(', ')}`} hitSlop={{ top: 9, bottom: 9 }} onPress={() => choose('Map data', linked.map((c) => c.text), (i) => void Linking.openURL(linked[i].url!))}>
      <Glass style={styles.strip}><T t="caption" numberOfLines={1} style={{ flexShrink: 1 }}>{of.slice(0, 2).map((c) => c.text).join(' · ')}</T><Icon name="info.circle" size={13} /></Glass>
    </Pressable>
  );
}
const styles = StyleSheet.create({ strip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' } });
