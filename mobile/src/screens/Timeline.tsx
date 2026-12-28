import { useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type FlatList } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { eveningLight } from '@core/sky-conditions.js';
import { sunPosition } from '@core/sun.js';
import { phaseOf } from '@core/theme.js';
import type { Phase } from '../engine/heavens';
import type { EngineState } from '../engine/engine';
import { around, firstOf, goneOf, lineOf, marksOf, noticeOf, quietRows, reasonOf, rowsFor, step, stillLit, sunRow, type Also, type Light as Evening, type Timed } from '../lib/around';
import { zone, zoneNote } from '../lib/history';
import { pointing, quick } from '../lib/place';
import { dayLight, groupsOf, SPAN_MS, sunsetAt } from '../lib/strip';
import { cueOf, verified, type Plane } from '../passes/cue';
import { hhmm } from '../passes/words';
import { useEngine, useLocation, useSession } from '../state/session';
import { SheetList } from '../ui/BottomSheet';
import { Btn, half, Pair, T, useReduced } from '../ui/kit';
import { Strip } from '../ui/Strip';
import { useTheme } from '../ui/theme';
import { Context, DIM, FocusCard, MoreRow, Note, TimeRow, useMeasures } from '../ui/TimeRow';
import { History } from './History';
import { Light } from './Light';

// The large sheet: the next 20 minutes from where you stand, what passed over home, and the light.
export function Timeline({ onPick, onFind }: { onPick: (id: string) => void; onFind: (id: string) => void }) {
  const c = useTheme(), { side } = useMeasures(), { where } = useLocation(), inset = useSafeAreaInsets(), [past, setPast] = useState(false), [light, setLight] = useState(false), [room, setRoom] = useState(0), [foot, setFoot] = useState(0);
  // In the largest text the buttons go along with the page when they would leave it too little room.
  const inline = room > 0 && room - foot < 240, button = { ...half, minHeight: 46, borderRadius: 15 };
  const actions = (
    <View onLayout={(e) => setFoot(e.nativeEvent.layout.height)} style={[styles.foot, { borderTopColor: c.line, paddingHorizontal: side }, inline ? { borderTopWidth: 0, paddingTop: 0 } : { paddingBottom: inset.bottom + 10 }]}>
      <Pair style={{ gap: 12 }}>
        {light ? <Btn small icon="arrow.left" title="Back to timeline" onPress={() => setLight(false)} style={button} />
          : <><Btn small icon={past ? 'location' : 'clock.arrow.circlepath'} title={past ? 'Back to now' : 'History'} onPress={() => setPast(!past)} style={button} /><Btn small icon="sun.max" title="Light & sky" onPress={() => setLight(true)} style={button} /></>}
      </Pair>
    </View>
  );
  const under = light ? ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const) : {};
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
      <View style={{ flex: 1 }}>
        {/* It stays where it is under the light: the way back finds the same place and plane. */}
        <View style={{ flex: 1 }} {...under}>{past ? <History actions={inline && !light ? actions : null} /> : <Upcoming key={where.place.kind} onPick={onPick} onFind={onFind} onLight={() => setLight(true)} actions={inline && !light ? actions : null} />}</View>
        {light && <View style={[StyleSheet.absoluteFill, { backgroundColor: c.sheet }]}><Light /></View>}
      </View>
      {(!inline || light) && actions}
    </View>
  );
}

// What the list is made from. It stands still under a finger and while the feed is late, but never
// against news that the feed is gone or that you are somewhere else.
function useSteady(e: EngineState) {
  const kept = useRef(e), held = useRef(0), k = kept.current, same = k.location.lat === e.location.lat && k.location.lon === e.location.lon;
  const late = same && e.feed.state === 'delayed' && k.feed.state === 'live';
  // ponytail: a hold ends by itself after 10 s, should iOS keep the end of a touch to itself.
  if (!late && !(same && e.feed.state === k.feed.state && Date.now() - held.current < 10000)) kept.current = e;
  return { s: kept.current, hold: (on: boolean) => { held.current = on ? Date.now() : 0; } };
}

type Item = { key: string; timed?: Timed; also?: Also; more?: boolean };
function Upcoming({ onPick, onFind, onLight, actions }: { onPick: (id: string) => void; onFind: (id: string) => void; onLight: () => void; actions: ReactNode }) {
  const { engine, config } = useSession(), e = useEngine(), { where } = useLocation(), { motion } = useReduced(), { width, side, scale } = useMeasures(), z = useMemo(() => zone(config.timeZone), [config.timeZone]);
  const { s, hold } = useSteady(e), l = e.location, minute = Math.floor(e.now / 60000), start = s.now;
  const list = useRef<FlatList<Item>>(null), box = useRef({ y: 0, high: 0, room: 0, from: 0 }), [chosen, setChosen] = useState<string | null>(null), [open, setOpen] = useState<boolean | null>(null);
  const fast = quick(where), live = e.feed.state === 'live', sure = verified(s.hills) && !fast, { timed, also, unsure } = around(s, { now: start, hills: s.hills, fast });

  // The card: the one you chose for as long as it means anything, else the one worth catching.
  const own = useRef<string | null>(null), last = useRef<Plane | null>(null), want = chosen && (engine.resolve(chosen) ?? chosen);
  if (!timed.some((t) => t.plane.id === own.current)) own.current = firstOf(timed);
  const focus = want ?? own.current, card = timed.find((t) => t.plane.id === focus) ?? null;
  if (card) last.current = card.plane;
  const news = want && !card ? engine.live(want) : null, gone = want && !card && live && sure && last.current ? goneOf(news ?? engine.find(want) ?? last.current, !!news, e.now) : null;

  const light = useMemo(() => eveningLight(e.now, l.lat, l.lon, hhmm), [minute, l.lat, l.lon]) as Evening;
  const { phase, word } = useMemo(() => {
    const up = (t: number) => sunPosition(t, l.lat, l.lon).altitude, now = up(e.now);
    return { phase: phaseOf(up(e.now + SPAN_MS / 2)) as Phase, word: dayLight(now, phaseOf(now) as Phase, up(e.now + 600000) > now) };
  }, [minute, l.lat, l.lon]);
  const groups = groupsOf(marksOf(timed), start, width), sunset = sunsetAt(light.sunset, start, width, scale), ids = timed.map((t) => t.plane.id);
  const rows = rowsFor(timed, card ? focus : null, groups.find((g) => g.ids.includes(focus ?? ''))?.ids ?? []);
  const quiet = live && sure && !timed.length && !gone, opened = useRef<boolean | null>(null);
  // Open by itself when it is short or all there is, and then it stays open: nothing folds away under a finger.
  if (live && (!timed.length || (opened.current == null && also.length <= 2))) opened.current = true;
  else if (live) opened.current ??= false;
  const unfolded = open ?? opened.current !== false, dim = !live;

  function choose(id: string | null) {
    if (!id) return;
    setChosen(id);
    const { y, high, room, from } = box.current;
    if (y < from) list.current?.scrollToOffset({ offset: Math.max(0, y - 12), animated: !motion });
    else if (y + high > from + room) list.current?.scrollToOffset({ offset: y + high - room + 12, animated: !motion });
  }
  const pick = (id: string) => () => { if (engine.find(id)) onPick(id); };
  // Find has to be right now, not when the button was drawn.
  const find = (id: string) => () => { const p = engine.live(id), q = engine.get(); if (p && cueOf(p, { now: q.now, feed: q.feed, hills: q.hills }).find) onFind(id); };
  const view = pointing(where, config.location) === 'no', notice = noticeOf({ feed: e.feed, hills: e.hills, busy: e.busy, fast });
  const place = where.place.kind === 'picked' ? 'Picked point' : where.place.kind === 'here' ? 'Here' : 'Home';

  const data: Item[] = [...rows.map((t) => ({ key: t.plane.id, timed: t })), ...(also.length ? [{ key: 'also', more: true }] : []), ...(unfolded ? also.map((a) => ({ key: `also ${a.plane.id}`, also: a })) : [])];
  const head = (
    <View>
      <Context>{[place, !fast && 'Next 20 minutes', zoneNote(z, e.now) && 'Phone time'].filter(Boolean).join(' · ')}</Context>
      {actions}
      {!fast && (
        <Strip start={start} groups={groups} focus={focus} onFocus={choose} labels={['Now', '+5 min', '+10', '+15', '+20']} now lane={sunset ? `Sunset · ${hhmm(light.sunset!)}` : word} sunset={sunset} onLane={onLight}
          phase={phase} dim={dim} still={motion} onHold={hold} label="Passes, next 20 minutes" said={card ? [card.plane.name, card.said, lineOf(card)].join(', ') : 'None'} onStep={(by) => choose(step(ids, focus, by))} />
      )}
      {quiet ? (
        <View style={{ paddingHorizontal: side, paddingTop: 20, paddingBottom: 6 }}>
          <T t="title" accessibilityRole="header">{unsure ? 'No reliable times yet.' : 'A quiet stretch'}</T>
          {!unsure && <T t="support" soft style={{ marginTop: 6 }}>No passes on current tracks. A new plane can appear at any time.</T>}
          {stillLit(light, e.now) && <T t="action" accessibilityRole="header" style={{ marginTop: 22 }}>Still catching the sun</T>}
          <T t="support" soft style={{ marginTop: stillLit(light, e.now) ? 6 : 16 }}>{light.line}</T>
        </View>
      ) : <MoreRow icon="sunset.fill" title={sunRow(light, e.now, !!sunset?.words)} onPress={onLight} />}
      {quiet && quietRows(light, e.now).map((t) => <MoreRow key={t} icon="sunset.fill" title={t} onPress={onLight} />)}
      {notice && <Note title={notice.title} onRetry={notice.retry ? engine.retry : undefined} />}
      {card ? (
        <FocusCard onLayout={(ev) => { const { y, height } = ev.nativeEvent.layout; Object.assign(box.current, { y, high: height }); }} dim={dim}
          time={card.time} name={card.plane.name} line={lineOf(card)} why={reasonOf(card, start)} said={[card.plane.name, card.said, lineOf(card), reasonOf(card, start)].filter(Boolean).join(', ')} onPress={pick(card.plane.id)}>
          {live && <Btn primary={!view} title={view ? 'Show plane' : ['Find plane', card.wait].filter(Boolean).join(' · ')} onPress={(view ? pick : find)(card.plane.id)} style={styles.find} textStyle={{ fontVariant: ['tabular-nums'] }} />}
        </FocusCard>
      ) : gone && <FocusCard name={gone.name} line={gone.line} onPress={news ? pick(news.id) : undefined} />}
    </View>
  );
  return (
    <SheetList<Item> ref={list} data={data} keyExtractor={(i) => i.key} initialNumToRender={12} ListHeaderComponent={head} contentContainerStyle={{ paddingBottom: 20 }}
      onLayout={(ev) => { box.current.room = ev.nativeEvent.layout.height; }} onScroll={(ev) => { box.current.from = ev.nativeEvent.contentOffset.y; }}
      onTouchStart={() => hold(true)} onTouchEnd={() => hold(false)} onTouchCancel={() => hold(false)} onMomentumScrollBegin={() => hold(true)} onMomentumScrollEnd={() => hold(false)}
      renderItem={({ item: { timed: t, also: a } }) => (
        <View style={{ opacity: dim ? DIM : 1 }}>
          {t ? <TimeRow time={t.time} name={t.plane.name} line={lineOf(t)} said={[t.plane.name, t.said, lineOf(t)].join(', ')} onPress={() => choose(t.plane.id)} />
            : a ? <TimeRow time={a.plane.inView ? 'Now' : null} name={a.plane.name} line={a.line} onPress={pick(a.plane.id)} />
              : <MoreRow title={`Also in the sky · ${also.length}`} open={unfolded} onPress={() => setOpen(!unfolded)} />}
        </View>
      )} />
  );
}
const styles = StyleSheet.create({
  foot: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, paddingBottom: 10 },
  find: { marginTop: 12, minHeight: 48, borderRadius: 15 },
});
