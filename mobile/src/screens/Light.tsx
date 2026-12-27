import { useEffect, useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { apiUrl } from '@core/api.js';
import { timeoutSignal } from '@core/signal.js';
import { contrailOutlook, eveningLight } from '@core/sky-conditions.js';
import { bars, stillLit, type Light as Evening } from '../lib/around';
import { zone, zoneNote } from '../lib/history';
import { label } from '../lib/place';
import { airportWords } from '../map/overlay';
import { hhmm } from '../passes/words';
import { useEngine, useLocation, useSession } from '../state/session';
import { SheetList } from '../ui/BottomSheet';
import { Line, T, TextBtn } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';
import { Context, useMeasures } from '../ui/TimeRow';

// How long planes catch the sun after it has set, and the air they fly in.
export function Light() {
  const { config, origin } = useSession(), e = useEngine(), { where } = useLocation(), minute = Math.floor(e.now / 60000), l = e.location, z = useMemo(() => zone(config.timeZone), [config.timeZone]);
  const light = useMemo(() => eveningLight(e.now, l.lat, l.lon, hhmm), [minute, l.lat, l.lon]) as Evening, [air, setAir] = useState<any>(null), home = e.at.atHome;
  const c = useTheme(), { side, scale, stacked } = useMeasures(), all = bars(light, e.now), words = (all.some((b) => b.until.length > 5) ? 136 : 42) * scale; // one width, so that the bars share a scale
  useEffect(() => {
    setAir(null);
    if (!home) return;
    let on = true;
    // Off, missing or broken is all the same here: there is no outlook.
    fetch(apiUrl('/api/upper-air', origin), { signal: timeoutSignal(10000) }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (on && d?.status === 'ok') setAir(d); }).catch(() => {});
    return () => { on = false; };
  }, [home]);
  const outlook = useMemo(() => (air ? (contrailOutlook(air.hours, e.now, hhmm) as any) : null), [air, minute]);
  const field = e.airports.find((a) => a.landing?.length || a.metar) ?? e.airports[0], said = field && airportWords(field);
  const from = [...e.sources].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0], age = from?.at ? Math.max(0, Math.round((e.now - from.at) / 1000)) : null;
  const head = (t: string) => <T t="action" accessibilityRole="header" style={{ marginTop: 24, marginBottom: 4 }}>{t}</T>;
  const fact = (k: string, v: string) => <View key={k} accessible accessibilityLabel={`${k}, ${v}`}><View style={styles.fact}><T t="support" soft>{k}</T><T t="support" style={{ flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{v}</T></View><Line /></View>;
  return (
    <SheetList data={[]} renderItem={() => null} contentContainerStyle={{ paddingBottom: 20 }} ListHeaderComponent={<>
      <Context>{`${label(where, config.location).text} · Light & sky${home && zoneNote(z, e.now) ? ` · times on this phone · ${z.hhmm(e.now)} at home` : ''}`}</Context>
      <View style={{ paddingHorizontal: side }}>
      {stillLit(light, e.now) && <T t="title" accessibilityRole="header" style={{ marginTop: 12 }}>Still catching the sun</T>}
      <T soft style={{ marginTop: 8 }}>{light.line}</T>
      {light.sunset != null && (
        <>
          <View style={styles.sunset}><T t="row" accessibilityRole="header" style={{ fontSize: 18, lineHeight: 23 }}>Sunlit until</T><T t="caption" soft>Sunset {hhmm(light.sunset)}</T></View>
          {all.map((b) => {
            const km = <T t="support" style={{ width: 47 * scale }}>{b.km}</T>, until = <T t="support" soft={b.over} style={{ width: stacked ? undefined : words, fontVariant: ['tabular-nums'], textAlign: 'right' }}>{b.until}</T>;
            const bar = <View style={[styles.track, !stacked && { flex: 1 }, { backgroundColor: c.fill }]}><View style={{ height: 9, borderRadius: 5, width: `${b.part * 100}%`, backgroundColor: b.over ? c.soft : AMBER, opacity: b.over ? 0.35 : 1 }} /></View>;
            return (
              <View key={b.km} accessible accessibilityLabel={`${b.km} up, ${b.until}`} style={stacked ? { paddingVertical: 8, gap: 6 } : styles.bar}>
                {stacked ? <><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>{km}{until}</View>{bar}</> : <>{km}{bar}{until}</>}
              </View>
            );
          })}
        </>
      )}
      {outlook && (
        <>
          {head('Contrails over home')}
          <T>{[outlook.headline, outlook.later].filter(Boolean).join(' ')}</T>
          {outlook.levels.map((v: any) => <T key={v.hPa} t="support" soft style={{ marginTop: 4 }}>{v.label}</T>)}
          <T t="caption" soft style={{ marginTop: 8 }}>Estimated from the {hhmm(outlook.at)} forecast{air.stale ? ', not updated for a while' : ''}. Engines and the air vary.</T>
          <TextBtn title="Weather data by Open-Meteo.com" onPress={() => void Linking.openURL('https://open-meteo.com/')} />
        </>
      )}
      {head('Right now')}
      {said ? fact(said.title, said.line) : fact('Airport', 'No weather report')}
      {fact('Aircraft', from && age != null ? `${from.own ? 'Your receiver' : from.id} · ${age < 5 ? 'just now' : age < 90 ? `${age} s ago` : `at ${hhmm(from.at)}`}` : 'No news yet')}
      </View>
    </>} />
  );
}
const styles = StyleSheet.create({
  sunset: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12, marginTop: 24, marginBottom: 6 },
  bar: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14 },
  track: { borderRadius: 5, overflow: 'hidden' },
  fact: { minHeight: 44, paddingVertical: 10, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 },
});
