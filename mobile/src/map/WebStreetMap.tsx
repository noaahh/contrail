import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import type { CanvasProps } from './Canvas';
import { featuresOf, layersFor, SOURCES, unchanged } from './layers';
import { inward, outward, ZOOM_MAX, ZOOM_MIN, type MapView } from './mercator';
import { page, tell, type Said } from './page';

// The map with streets for Expo Go, which has a web view but no MapLibre: the same style and the
// same overlay in a page. Only loaded when that is so (streets.ts).
const ICONS = { 'plane-amber': require('../../assets/plane-amber.png'), 'plane-light': require('../../assets/plane-light.png'), 'plane-dark': require('../../assets/plane-dark.png') };
let icons: Promise<Record<string, string>> | null = null;
const readIcons = () => (icons ??= Promise.all(Object.entries(ICONS).map(async ([k, m]) => {
  const a = await Asset.fromModule(m).downloadAsync();
  return [k, `data:image/png;base64,${await new File(a.localUri!).base64()}`];
})).then(Object.fromEntries).catch((e) => { icons = null; throw e; }));

export function StreetMap({ ref, url, basemap, ground, start, frame, overlay, still, quiet, onView, onTap, onStreets }: CanvasProps) {
  const web = useRef<WebView<{}>>(null), f = useRef(frame), last = useRef<MapView>(start), [pics, setPics] = useState<Record<string, string> | null>(null);
  f.current = frame;
  const had = useRef<ReturnType<typeof featuresOf> | null>(null), sent = useRef<ReturnType<typeof featuresOf> | null>(null), data = useMemo(() => (had.current = unchanged(had.current, featuresOf(overlay))), [overlay]);
  const say = (what: Parameters<typeof tell>[0], v: unknown) => web.current?.injectJavaScript(tell(what, v));
  const at = (v: MapView) => { const o = outward(v, f.current); return { center: [o.lon, o.lat] as [number, number], zoom: o.zoom }; };
  useImperativeHandle(ref, () => ({ fly(to) { last.current = to; say('fly', { ...at(to), ms: still ? 0 : 350 }); } }), [still]);
  useEffect(() => { let on = true; readIcons().then((p) => { if (on) setPics(p); }, () => { if (on) onStreets('failed'); }); return () => { on = false; }; }, []);
  // One page for each style: by night another one, where the last was left.
  const html = useMemo(() => (pics && url ? page({ url, ground, ...at(last.current), min: ZOOM_MIN, max: ZOOM_MAX, quiet, icons: pics, layers: layersFor(basemap.fonts), data }) : null), [pics, url, basemap]);
  useEffect(() => {
    const was = sent.current, now = SOURCES.filter((s) => data[s] !== was?.[s]);
    sent.current = data;
    if (now.length) say('data', Object.fromEntries(now.map((s) => [s, data[s]])));
  }, [data]);
  useEffect(() => say('quiet', quiet), [quiet]);
  function heard(m: Said) {
    if (m[0] === 'view') { last.current = inward({ lat: m[1], lon: m[2], zoom: m[3] }, f.current); onView(last.current, m[4]); }
    else if (m[0] === 'tap') onTap(m[1], m[2]);
    else {
      // What changed while the page was loading.
      if (m[0] === 'ready') { say('data', data); say('quiet', quiet); }
      onStreets(m[0]);
    }
  }
  if (!html) return null;
  return (
    <WebView<{}> ref={web} source={{ html, baseUrl: 'https://contrail.invalid/' }} style={[StyleSheet.absoluteFill, { backgroundColor: ground }]}
      originWhitelist={['*']} onShouldStartLoadWithRequest={(r) => r.url.startsWith('https://contrail.invalid') || r.url === 'about:blank'}
      scrollEnabled={false} bounces={false} automaticallyAdjustContentInsets={false} contentInsetAdjustmentBehavior="never" textInteractionEnabled={false} accessibilityElementsHidden
      onMessage={(e) => heard(JSON.parse(e.nativeEvent.data))} onError={() => onStreets('failed')} onContentProcessDidTerminate={() => onStreets('failed')} />
  );
}
