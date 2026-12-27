import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiUrl } from '@core/api.js';
import { timeoutSignal } from '@core/signal.js';
import { contrailOutlook, eveningLight } from '@core/sky-conditions.js';
import { useEngine, useLocation, useLog, useSession } from '../state/session';
import { furthest, LIMIT, nameOfDay, rowsOf, slice, zone, type Row } from '../lib/history';
import { label } from '../lib/place';
import { airportWords } from '../map/overlay';
import { cueOf, rowTime, type Plane } from '../passes/cue';
import { hhmm } from '../passes/words';
import { Btn, Icon, Line, T, TextBtn } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';

// The large sheet: what comes over, what passed over home, and the light.
const TABS = ['Upcoming', 'History', 'Light & sky'] as const;
export function Timeline({ onPick }: { onPick: (id: string) => void }) {
  const c = useTheme(), [tab, setTab] = useState<(typeof TABS)[number]>('Upcoming');
  return (
    <View style={{ flex: 1 }}>
      <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: c.fill }]}>
        {TABS.map((t) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityLabel={t} accessibilityState={{ selected: t === tab }} hitSlop={{ top: 6, bottom: 6 }} onPress={() => setTab(t)} style={[styles.tab, t === tab && { backgroundColor: c.fill }]}>
            <T t="label" amber={t === tab} soft={t !== tab} numberOfLines={1} maxFontSizeMultiplier={1.25}>{t}</T>
          </Pressable>
        ))}
      </View>
      <View style={{ flex: 1 }}>{tab === 'Upcoming' ? <Upcoming onPick={onPick} /> : tab === 'History' ? <History /> : <Light />}</View>
    </View>
  );
}

// What comes over, soonest first, then everything else in view: also the way to every plane without seeing the picture.
function Upcoming({ onPick }: { onPick: (id: string) => void }) {
  const { engine } = useSession(), e = useEngine(), { where } = useLocation(), picked = where.place.kind === 'picked', inset = useSafeAreaInsets(), touching = useRef(false), order = useRef<string[]>([]);
  const all = [...e.passes, ...e.others], sure = e.hills === 'ready' || e.hills === 'none';
  // Rows do not change places under a finger.
  if (!touching.current) order.current = all.map((p) => p.id);
  const sorted = [...all].sort((a, b) => order.current.indexOf(a.id) - order.current.indexOf(b.id)), over = new Set(e.passes.map((p) => p.id));
  const row = (p: Plane) => {
    const c = cueOf(p, { now: e.now, feed: e.feed, hills: e.hills }), time = rowTime(p, c, e.now);
    return (
      <Pressable key={p.id} accessibilityRole="button" onPress={() => onPick(p.id)} style={({ pressed }) => [{ minHeight: 80, paddingHorizontal: 20, paddingVertical: 12, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }]}>
        <View style={styles.row}><T t="row" style={{ flex: 1 }}>{p.name}</T>{time && over.has(p.id) ? <T t="label" amber style={{ fontVariant: ['tabular-nums'] }}>{time}</T> : null}</View>
        <T t="support" soft style={{ marginTop: 4 }}>{[c.status, c.line].filter(Boolean).join(' · ')}</T>
        {p.reason && <T t="caption" amber style={{ marginTop: 2 }}>{p.reason}</T>}
        <View style={{ position: 'absolute', left: 20, right: 0, bottom: 0 }}><Line /></View>
      </Pressable>
    );
  };
  const first = sorted.filter((p) => over.has(p.id) && sure), rest = sorted.filter((p) => !first.includes(p));
  return (
    <ScrollView onTouchStart={() => { touching.current = true; }} onTouchEnd={() => { touching.current = false; }} onTouchCancel={() => { touching.current = false; }}
      refreshControl={<RefreshControl refreshing={false} tintColor="#fff" onRefresh={() => engine.retry()} />} contentContainerStyle={{ paddingBottom: inset.bottom + 60 }}>
      <T t="support" soft style={styles.note}>{picked ? 'Upcoming at picked point.' : e.at.atHome ? 'Over home.' : 'Upcoming here · estimated from live tracks.'} Times are estimates. Planes can turn.</T>
      {first.map(row)}
      {!first.length && <T soft style={styles.note}>{e.feed.state === 'starting' ? 'Checking the sky…' : e.feed.state === 'offline' ? 'Your sky comes back when you reconnect.' : sure ? 'No passes coming up.' : 'Checking what will clear the hills…'}</T>}
      {rest.length > 0 && <T t="label" soft accessibilityRole="header" style={{ marginHorizontal: 20, marginTop: 24 }}>Also in the sky</T>}
      {rest.map(row)}
    </ScrollView>
  );
}


// A day of home at a time, as the server recorded it.
function History() {
  const { api, clock, config, log, stats } = useSession(), book = useLog(), inset = useSafeAreaInsets(), z = useMemo(() => zone(config.timeZone), [config.timeZone]);
  const [back, setBack] = useState(0), [open, setOpen] = useState<string | null>(null), [turn, setTurn] = useState(0), [passes, setPasses] = useState<any[] | 'failed' | null>(null), now = clock.now();
  useEffect(() => {
    let on = true;
    setPasses(null);
    const load = () => { const { since, until } = slice(z, clock.now(), back); api.readHistory(LIMIT, since, until).then((r: any) => { if (on) setPasses(Array.isArray(r?.passes) ? r.passes : 'failed'); }, () => { if (on) setPasses((p) => (Array.isArray(p) ? p : 'failed')); }); };
    load();
    const t = back ? undefined : setInterval(load, 60000);
    return () => { on = false; clearInterval(t); };
  }, [back, turn, z]);
  const rows = useMemo(() => (Array.isArray(passes) ? rowsOf(passes, book.log, z) : []), [passes, book.log, z]), most = furthest(z, now, stats()?.totals?.since);
  const go = (n: number) => { setOpen(null); setBack(n); };
  const arrow = (title: string, icon: string, off: boolean, n: number) => <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: off }} disabled={off} onPress={() => go(n)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.35 : 1 }}><Icon name={icon} size={16} /></Pressable>;
  return (
    <FlatList data={rows} keyExtractor={(r) => r.key} extraData={open} initialNumToRender={12} contentContainerStyle={{ paddingBottom: inset.bottom + 60 }}
      ListHeaderComponent={
        <>
          <T t="support" soft style={styles.note}>Recorded over home{zoneNote(z, now) && ` · ${zoneNote(z, now)}`}</T>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 8 }}>
            {arrow('Previous day', 'chevron.left', back >= most, back + 1)}
            <T t="row" accessibilityRole="header" accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: 'center' }}>{nameOfDay(z, now, back)}</T>
            {arrow('Next day', 'chevron.right', !back, back - 1)}
          </View>
          {passes === null && <T soft style={styles.note}>Looking back…</T>}
          {passes === 'failed' && <View style={[styles.note, { flexDirection: 'row', alignItems: 'center' }]}><T soft style={{ flex: 1 }}>Can’t load history.</T><TextBtn title="Retry" onPress={() => setTurn(turn + 1)} /></View>}
          {Array.isArray(passes) && !passes.length && <T soft style={styles.note}>No passes recorded that day.</T>}
          {rows.length >= LIMIT && <T t="caption" soft style={styles.note}>Showing the latest 500 passes.</T>}
        </>
      }
      renderItem={({ item: r }) => <Passed row={r} open={open === r.key} onPress={() => setOpen(open === r.key ? null : r.key)}
        onMark={() => (r.sighting ? log.remove(r.sighting) : !!log.mark(r.pass, null, r.pass.at))} />} />
  );
}
function Passed({ row: r, open, onPress, onMark }: { row: Row; open: boolean; onPress: () => void; onMark: () => boolean }) {
  const [mine, setMine] = useState(false), [failed, setFailed] = useState(false);
  return (
    <View style={{ paddingHorizontal: 20 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={[r.name, r.time, r.route, r.angle, r.sighting && 'Spotted'].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => ({ minHeight: 72, paddingVertical: 10, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <T t="action" style={{ flexShrink: 1 }}>{r.name}</T>{r.sighting ? <Icon name="checkmark" size={13} color={AMBER} /> : null}<View style={{ flex: 1 }} /><T t="support" style={{ fontVariant: ['tabular-nums'] }}>{r.time}</T>
        </View>
        <T t="support" soft style={{ marginTop: 2 }}>{r.route}</T><T t="caption" soft style={{ marginTop: 2 }}>{r.angle}</T>
      </Pressable>
      {open && (
        <View style={{ paddingBottom: 12 }}>
          <T t="support" soft>{r.detail}</T>
          {failed && <T t="support" style={{ marginTop: 4 }}>Couldn’t save. Try again.</T>}
          <Btn small icon={r.sighting ? undefined : 'checkmark'} disabled={!!r.sighting && !mine} title={!r.sighting ? 'Spotted it' : mine ? 'Spotted · Undo' : 'Already spotted'} onPress={() => { const ok = onMark(); setFailed(!ok); if (ok) setMine(!r.sighting); }} style={{ marginTop: 8 }} />
        </View>
      )}
      <Line />
    </View>
  );
}
// Only said when it matters: home's clock shows another time than this phone.
const zoneNote = (z: ReturnType<typeof zone>, now: number) => (z.hhmm(now) === hhmm(now) ? null : `home time, ${z.hhmm(now)} there now`);

// How long planes catch the sun after it has set, and the air they fly in.
function Light() {
  const { config, origin } = useSession(), e = useEngine(), { where } = useLocation(), inset = useSafeAreaInsets(), minute = Math.floor(e.now / 60000), l = e.location, z = useMemo(() => zone(config.timeZone), [config.timeZone]);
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
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: inset.bottom + 60 }}>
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
const styles = StyleSheet.create({
  tabs: { height: 36, marginHorizontal: 20, marginTop: 4, marginBottom: 8, borderRadius: 10, padding: 2, flexDirection: 'row' },
  tab: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  note: { paddingHorizontal: 20, paddingVertical: 8 },
  fact: { minHeight: 44, paddingVertical: 10, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 16 },
});
