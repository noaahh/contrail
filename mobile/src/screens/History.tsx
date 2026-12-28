import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, View, type FlatList } from 'react-native';
import { sunPosition } from '@core/sun.js';
import { phaseOf } from '@core/theme.js';
import type { Phase } from '../engine/heavens';
import { step } from '../lib/around';
import { furthest, inSpan, LIMIT, midnight, rowsOf, slice, titleOfDay, zone, zoneNote, type Row } from '../lib/history';
import { AFTER_MS, groupsOf, SPAN_MS, spanOf, STEP_MS } from '../lib/strip';
import { cap } from '../passes/words';
import { useLog, useSession } from '../state/session';
import { SheetList } from '../ui/BottomSheet';
import { Btn, Icon, T, useReduced } from '../ui/kit';
import { Strip } from '../ui/Strip';
import { AMBER } from '../ui/theme';
import { Context, FocusCard, MoreRow, Note, TimeRow, useMeasures } from '../ui/TimeRow';
import { choose } from './Place';

// What the server recorded over home, 20 minutes and a day of home at a time. Never where you are:
// other places are not recorded.
const kept = new Map<string, { at: number; passes: any[] }>(); // by server and day, until the app ends
type Item = { key: string; row?: Row };
export function History({ actions }: { actions: ReactNode }) {
  const { api, clock, config, log, origin, stats } = useSession(), book = useLog(), { motion } = useReduced(), { width, side } = useMeasures(), z = useMemo(() => zone(config.timeZone), [config.timeZone]);
  const [now, setNow] = useState(clock.now), [back, setBack] = useState(0), [want, setWant] = useState<number | null>(null), [focus, setFocus] = useState<string | null>(null), [all, setAll] = useState(false);
  const [failed, setFailed] = useState(false), [turn, setTurn] = useState(0), [, heard] = useState(0), [mine, setMine] = useState<ReadonlySet<string>>(new Set()), [unsaved, setUnsaved] = useState<string | null>(null);
  const list = useRef<FlatList<Item>>(null), from = midnight(z, now, back), to = back ? midnight(z, now, back - 1) : now, id = `${origin} ${from}`, passes = kept.get(id)?.passes;

  useEffect(() => { const t = setInterval(() => setNow(clock.now()), 10000); return () => clearInterval(t); }, []);
  useEffect(() => {
    let on = true;
    setFailed(false);
    const load = () => {
      const asked = clock.now(), { since, until } = slice(z, asked, back);
      api.readHistory(LIMIT, since, until).then((r: any) => {
        if (!Array.isArray(r?.passes)) throw new Error('no history');
        kept.set(`${origin} ${since}`, { at: asked, passes: r.passes });
        if (on) { setFailed(false); heard((n) => n + 1); }
      }).catch(() => { if (on) setFailed(true); });
    };
    // A day that is over does not change any more.
    if (!back || (kept.get(id)?.at ?? 0) < to) load();
    const t = back ? undefined : setInterval(load, 60000);
    return () => { on = false; clearInterval(t); };
  }, [id, turn]);

  const rows = useMemo(() => (passes ? rowsOf(passes, book.log, z) : []), [passes, book.log, z]), most = furthest(z, now, stats()?.totals?.since);
  const { start, end } = spanOf(want ?? (back ? rows[0]?.pass.at ?? to : to), { from, to });
  const shown = inSpan(rows, start, end), groups = groupsOf(shown.map((r) => ({ id: r.key, at: r.pass.at })), start, width);
  const card = rows.find((r) => r.key === focus) ?? shown[0] ?? null, listed = (all ? rows : shown).filter((r) => r !== card), more = !all && rows.some((r) => r.pass.at < start);
  const phase = useMemo(() => phaseOf(sunPosition((start + end) / 2, config.location.lat, config.location.lon).altitude) as Phase, [Math.floor(start / 60000)]);

  const day = (n: number) => { setBack(n); setWant(null); setFocus(null); setAll(false); setUnsaved(null); };
  // One from outside the 20 minutes brings its own.
  function look(key: string | null) {
    const r = rows.find((x) => x.key === key);
    if (!r) return;
    setFocus(r.key); setUnsaved(null);
    if (!shown.includes(r)) { setWant(r.pass.at + AFTER_MS); setAll(true); }
    list.current?.scrollToOffset({ offset: 0, animated: !motion });
  }
  function mark(r: Row) {
    const ok = r.sighting ? log.remove(r.sighting) : !!log.mark(r.pass, null, r.pass.at);
    setUnsaved(ok ? null : r.key);
    if (ok) setMine((m) => { const n = new Set(m); r.sighting ? n.delete(r.key) : n.add(r.key); return n; });
  }
  const arrow = (title: string, icon: string, off: boolean, n: number) => (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: off }} disabled={off} onPress={() => day(n)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: off ? 0.35 : 1 }}><Icon name={icon} size={16} color={AMBER} /></Pressable>
  );
  const menu = () => { const days = Array.from({ length: most + 1 }, (_, i) => titleOfDay(z, now, i)); choose('', days, day); };
  const note = zoneNote(z, now), title = titleOfDay(z, now, back), late = !back && end === to, order = [...shown].reverse().map((r) => r.key);
  const head = (
    <View>
      <Context>{['Recorded over home', note ? cap(note) : 'Home time'].join(' · ')}</Context>
      {actions}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: side - 16, marginBottom: 6 }}>
        {arrow('Previous day', 'chevron.left', back >= most, back + 1)}
        <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint="Choose a day" onPress={menu} style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <T t="row" accessibilityLiveRegion="polite" style={{ flexShrink: 1, fontSize: 18, lineHeight: 23, textAlign: 'center' }}>{title}</T><Icon name="chevron.down" size={12} />
        </Pressable>
        {arrow('Next day', 'chevron.right', !back, back - 1)}
      </View>
      <Strip start={start} from={from} groups={groups} focus={card?.key ?? null} onFocus={look} labels={[0, 1, 2, 3, 4].map((i) => { const t = start + i * STEP_MS; return t < from ? null : z.hhmm(t); })}
        lane={late ? 'Last 20 minutes' : 'Recorded over home'} phase={phase} still={motion} label="Recorded over home" said={card ? [card.name, card.time, card.route].join(', ') : 'None'} onStep={(by) => look(step(order, card?.key ?? null, by))} />
      {failed ? <Note title={passes ? 'Showing saved history.' : 'Can’t load history.'} onRetry={() => setTurn(turn + 1)} /> : !passes && <Note title="Looking back…" />}
      {passes && (!rows.length ? <Note title={back ? 'No passes recorded that day.' : 'No passes recorded today.'} /> : !shown.length && <Note title="No passes in these 20 minutes." />)}
      {rows.length >= LIMIT && <Note title="Showing the latest 500 passes." />}
      {card && (
        <FocusCard time={card.time} name={card.name} line={card.route} why={card.angle} mark={!!card.sighting} said={[card.name, card.time, card.route, card.angle, card.sighting && 'Spotted'].filter(Boolean).join(', ')}>
          <T t="caption" soft style={{ marginTop: 6 }}>{card.detail}</T>
          {unsaved === card.key && <T t="support" accessibilityLiveRegion="polite" style={{ marginTop: 6 }}>Couldn’t save. Try again.</T>}
          <Btn primary={!card.sighting} icon={card.sighting ? undefined : 'checkmark'} disabled={!!card.sighting && !mine.has(card.key)} title={!card.sighting ? 'Spotted it' : mine.has(card.key) ? 'Spotted · Undo' : 'Already spotted'} onPress={() => mark(card)} style={{ marginTop: 12, minHeight: 48, borderRadius: 15 }} />
        </FocusCard>
      )}
    </View>
  );
  return (
    <SheetList<Item> ref={list} data={[...listed.map((row) => ({ key: row.key, row })), ...(more ? [{ key: 'more' }] : [])]} keyExtractor={(i) => i.key} initialNumToRender={12} ListHeaderComponent={head} contentContainerStyle={{ paddingBottom: 20 }}
      renderItem={({ item: { row: r } }) => (r ? <TimeRow time={r.time} name={r.name} line={`${r.route} · ${r.up}`} mark={!!r.sighting} onPress={() => look(r.key)} /> : <MoreRow title={back ? 'Earlier that day' : 'Earlier today'} open={false} onPress={() => setAll(true)} />)} />
  );
}
