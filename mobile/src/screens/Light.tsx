import { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { apiUrl } from '@core/api.js';
import { timeoutSignal } from '@core/signal.js';
import { contrailOutlook, eveningLight } from '@core/sky-conditions.js';
import { zone, zoneNote } from '../lib/history';
import { label } from '../lib/place';
import { airportWords } from '../map/overlay';
import { hhmm } from '../passes/words';
import { useEngine, useLocation, useSession } from '../state/session';
import { Line, T, TextBtn } from '../ui/kit';

// How long planes catch the sun after it has set, and the air they fly in.
export function Light() {
  const { config, origin } = useSession(), e = useEngine(), { where } = useLocation(), minute = Math.floor(e.now / 60000), l = e.location, z = useMemo(() => zone(config.timeZone), [config.timeZone]);
  const light = useMemo(() => eveningLight(e.now, l.lat, l.lon, hhmm), [minute, l.lat, l.lon]) as any, [air, setAir] = useState<any>(null), home = e.at.atHome;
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
  const head = (t: string) => <T t="label" soft accessibilityRole="header" style={{ marginTop: 24, marginBottom: 4 }}>{t}</T>;
  const fact = (k: string, v: string) => <View key={k} accessible accessibilityLabel={`${k}, ${v}`}><View style={styles.fact}><T t="support" soft>{k}</T><T t="support" style={{ flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{v}</T></View><Line /></View>;
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 }}>
      <T t="support" soft>{label(where, config.location).text}{home && zoneNote(z, e.now) ? ` · times on this phone · ${z.hhmm(e.now)} at home` : ''}</T>
      <T style={{ marginTop: 12 }}>{light.line}</T>
      {light.sunset != null && (
        <>
          {head('Sunlit until')}
          {fact('Sunset', hhmm(light.sunset))}
          {light.rows.map((r: any) => fact(`${r.heightM / 1000} km up`, r.until == null ? 'Sunlit all night' : r.until <= e.now ? 'Already in shadow' : hhmm(r.until)))}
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
    </ScrollView>
  );
}
const styles = StyleSheet.create({ fact: { minHeight: 44, paddingVertical: 10, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 } });
