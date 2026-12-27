import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { furthest, LIMIT, nameOfDay, rowsOf, slice, zone, zoneNote, type Row } from '../lib/history';
import { useLog, useSession } from '../state/session';
import { Btn, Icon, Line, T, TextBtn } from '../ui/kit';
import { AMBER } from '../ui/theme';

// A day of home at a time, as the server recorded it.
export function History() {
  const { api, clock, config, log, stats } = useSession(), book = useLog(), z = useMemo(() => zone(config.timeZone), [config.timeZone]);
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
    <FlatList data={rows} keyExtractor={(r) => r.key} extraData={open} initialNumToRender={12} contentContainerStyle={{ paddingBottom: 20 }}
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
const styles = StyleSheet.create({ note: { paddingHorizontal: 20, paddingVertical: 8 } });
