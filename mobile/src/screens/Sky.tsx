import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Alert, AppState, Linking, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedReaction, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { dirOf, project, unproject } from '@core/projection.js';
import { useEngine, useLocation, useSession } from '../state/session';
import { settings, useSettings } from '../state/settings';
import { links } from '../state/link';
import { usePhoto } from '../state/usePhoto';
import { useSpot } from '../state/useSpot';
import { Find } from '../find/Find';
import { Identify, numberBadge } from '../find/Identify';
import { label, pointing, quick } from '../lib/place';
import { LiveMap, type Kept } from '../map/LiveMap';
import { Picker } from '../map/Picker';
import { cueOf, emptyCue, verified, whileQuick, type Plane } from '../passes/cue';
import { ahead, bearingWords, statusOf, type Do } from '../passes/status';
import { drag, pinch, wrap360, type View as Look } from '../sky/camera';
import { planeAt, whereAt } from '../sky/paint';
import { elsewhere, motionOf, type Compass } from '../sky/motion';
import { SkyCanvas } from '../sky/SkyCanvas';
import { Turning } from '../sky/Turning';
import { useSky, type Sky } from '../sky/useSky';
import { BottomSheet } from '../ui/BottomSheet';
import { Btn, Glass, half, whole, Icon, Line, Pair, Round, Sheet, SheetHead, T, TextBtn, useReduced } from '../ui/kit';
import { AMBER } from '../ui/theme';
import { callsignOf, freshOf } from '../lib/flight';
import { FlightData, PlaneHead, useLast } from './FlightData';
import { HomeAlert, useAlert } from './HomeAlert';
import { choose } from './Place';
import { Timeline } from './Timeline';

// then: what to do once back here, from a sheet.
export type Routes = { Sky: { then?: 'map' | 'pick' } | undefined; SeenHere: { lat: number; lon: number; when: string }; Place: undefined; Point: undefined; Logbook: { open?: string } | undefined; Settings: undefined };

const NAME = 'identify'; // instead of a plane's id: no plane yet
// In front, and not under the control centre or a call.
function useFront() {
  const [front, set] = useState(AppState.currentState !== 'background');
  useEffect(() => { const sub = AppState.addEventListener('change', (s) => set(s === 'active')); return () => sub.remove(); }, []);
  return front;
}
// The root: the sky, the sheet with the next plane or the chosen one, and Find in their place.
export function SkyScreen() {
  const session = useSession(), { engine, location, config, alerts } = session, alert = useAlert(), e = useEngine(), { where, access } = useLocation(), s = useSettings();
  const nav = useNavigation<NativeStackNavigationProp<Routes>>(), { params } = useRoute<RouteProp<Routes, 'Sky'>>(), focused = useIsFocused(), inset = useSafeAreaInsets(), size = useWindowDimensions(), { motion } = useReduced();
  const top = inset.top + 8 + 44 + 6 + 26, full = size.height - inset.top - 8;
  const [large, setLarge] = useState<false | 'timeline' | 'data'>(false), [moved, setMoved] = useState(false), [finding, setFinding] = useState<string | null>(null), [naming, setNaming] = useState(false), [hand, setHand] = useState(false);
  const [map, setMap] = useState(false), [picking, setPicking] = useState(false), kept = useRef<Kept>(null);
  const [short, setShort] = useState(156 + inset.bottom), [heading, setHeading] = useState(s.heading);

  const faced = useRef(false), before = useRef<Look | null>(null), back = useRef<Look | null>(null), fromList = useRef(false);
  // The phone turns the sky unless you took over: paused by hand, or aside for the plane you chose.
  const [paused, setPaused] = useState(false), [aside, setAside] = useState(false), [compass, setCompass] = useState<Compass>('waiting'), [absent, setAbsent] = useState(false), [overhead, setOverhead] = useState(false), [asked, setAsked] = useState(Platform.OS === 'web'), front = useFront();
  const sky = useSky(session, size, {
    top, heading: s.heading, still: motion, lowPower: s.lowPower,
    onMoved: () => { faced.current = true; before.current = null; setMoved(true); if (finding) setHand(true); else if (!naming && !manual) setPaused(true); },
    onGaze: (d, up) => { engine.setGaze(d); setOverhead(up); setHeading(((Math.atan2(d[0], d[1]) * 180) / Math.PI + 360) % 360); },
  });
  const plane = e.selected, fast = quick(where), cue = plane ? cueOf(plane, { now: e.now, feed: e.feed, hills: e.hills }) : null, say = cue && fast ? whileQuick(cue) : cue;
  const pinned = finding ? e.pinned : null, spot = useSpot(pinned ?? plane), data = large === 'data' ? plane : null, photo = usePhoto(plane, !!data), fresh = plane && freshOf(plane, e.feed, e.now), last = useLast(plane, fresh?.state === 'live');
  const chosen = finding ?? plane?.id ?? null, inView = !!plane?.inView;
  useEffect(() => { sky.chosen.value = chosen; }, [chosen]);
  const mapped = map && !finding && !naming && s.place != null; // the map is what you see
  useEffect(() => { sky.covered.value = !!large || mapped || picking; }, [large, mapped, picking]);
  useEffect(() => { if (!params?.then) return; params.then === 'map' ? setMap(true) : setPicking(true); nav.setParams({ then: undefined }); }, [params?.then]);

  const manual = absent || elsewhere(where, config.location), hidden = !asked || !front || !focused || s.place == null || !!large || map || picking || !!finding || naming;
  const wish = { follow: s.follow, access: access.status, manual, hidden, paused, aside, gaveUp: compass === 'none' }, { run, control } = motionOf(wish);
  const resumes = motionOf({ ...wish, aside: false, hidden: false }).run; // once nothing is chosen any more
  useEffect(() => { if (compass === 'on') faced.current = true; }, [compass]);
  useEffect(() => { if (s.follow !== false) setPaused(false); }, [s.follow !== false]);
  useEffect(() => { if (!plane) setAside(false); }, [!plane]);
  // VoiceOver starts with a sky that stands still.
  useEffect(() => {
    if (Platform.OS === 'web') return; // the browser build always says it has one
    const quiet = (on: boolean) => { if (on) setPaused(true); };
    AccessibilityInfo.isScreenReaderEnabled().then(quiet).catch(() => {}).finally(() => setAsked(true));
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', quiet);
    return () => sub.remove();
  }, []);
  function pause() { setPaused(true); settings.set({ heading: sky.view.value.heading }); }
  function resume() {
    faced.current = true; before.current = null;
    sky.fly.value = null; sky.speed.value = null; sky.following.value = false;
    setPaused(false); setAside(false); setMoved(false); setCompass('waiting');
    if (control === 'ask') nav.navigate('Point');
  }
  const noLocation = () => Alert.alert('Allow location in Settings to follow your phone.', undefined, [{ text: 'Open Settings', onPress: () => void Linking.openSettings() }, { text: 'Cancel', style: 'cancel' }]);

  const aim = (p: Plane) => (p.inView || !p.opening ? p.now : p.opening);
  const show = (p: Plane, bottom: number) => { const a = aim(p); sky.face(a.bearing, a.elevation, bottom, p.inView); };
  // The first plane worth looking for is where the view starts, unless you looked elsewhere already.
  // Never while the phone is about to turn it: the sky would swing there and back.
  const still = control != null && control !== 'pause';
  useEffect(() => { if (!faced.current && still && e.featured && s.place) { faced.current = true; show(e.featured, short); } }, [e.featured?.id, s.place, still]);
  // A plane chosen behind the hills comes out: from then on the view follows it.
  useEffect(() => { if (plane && inView && !moved && !finding && aside) sky.following.value = true; }, [inView]);

  function select(id: string | null) {
    if (finding || naming) return;
    if (!id) { if (!plane) return; engine.select(null); sky.following.value = false; if (before.current && !moved && !resumes) sky.flyTo(before.current); before.current = null; return; }
    if (!plane) before.current = { ...sky.view.value };
    engine.select(id);
    const p = engine.get().selected;
    faced.current = true; setMoved(false); setAside(true);
    if (p) show(p, 252 + inset.bottom);
  }
  // From above and back: the sky then shows the plane chosen on the map, or where it is hidden.
  function turnOver() { if (map && plane) { setMoved(false); setAside(true); show(plane, short); } setMap(!map); }
  // How much of the horizon the sky shows from edge to edge.
  const across = useMemo(() => { const c = sky.cam.value, y = c.cy, a = unproject(c, 0, y), b = unproject(c, size.width, y); return (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI; }, [mapped]);
  function recentre() { const p = plane ?? e.featured; setMoved(false); if (plane) setAside(true); if (p) show(p, short); else sky.face(heading, 23, short); }

  // --- Find ---
  const can = pointing(where, config.location);
  const tooFast = () => quick(location.get().where);
  function point(id: string) {
    if (tooFast()) return;
    if (can === 'no') { void location.useMine(); return; }
    const begin = () => { if (!tooFast()) id === NAME ? identify() : start(id); };
    if (can === 'ask' && s.follow !== false && Platform.OS === 'ios') {
      Alert.alert('Are you at home?', 'Directions are worked out from there.', [{ text: 'I’m at home', onPress: () => { location.atHome(); begin(); } }, { text: 'Use my location', onPress: () => void location.useMine() }, { text: 'Cancel', style: 'cancel' }]);
      return;
    }
    begin();
  }
  function identify() {
    engine.select(null);
    back.current = { ...sky.view.value };
    sky.fly.value = null; sky.speed.value = null; sky.following.value = false; sky.finding.value = true;
    setNaming(true);
  }
  // Done goes back to the view from before; a plane that was picked stays where the phone saw it.
  function named(id: string | null) {
    land(); setNaming(false);
    if (id) { engine.select(id); setMoved(false); setAside(true); sky.following.value = true; } else if (back.current && !resumes) sky.flyTo(back.current);
  }
  function start(id: string) {
    back.current = { ...sky.view.value };
    engine.pin(id);
    if (!engine.get().pinned) { engine.pin(null); return; }
    sky.fly.value = null; sky.speed.value = null; sky.following.value = false;
    sky.finding.value = true; sky.alone.value = true;
    setHand(false); setFinding(id);
  }
  // The phone no longer turns the sky: it stays where it points.
  function land() {
    const c = sky.cam.value;
    if (sky.phone.value) sky.view.value = { heading: c.heading, pitch: Math.max(-8, c.pitch), fov: c.fov };
    sky.release(); sky.finding.value = false; sky.alone.value = false;
  }
  function stop() {
    land();
    engine.pin(null); setFinding(null); setHand(false); setMoved(false);
    if (plane ? motionOf({ ...wish, hidden: false }).run : resumes) return; // the phone has the sky again
    if (back.current) sky.flyTo(back.current);
    // What you were looking for stays chosen, so the view and the sheet are about the same plane.
    if (plane && aside) sky.following.value = plane.inView;
  }

  // Another place means another feed, and for a moment no plane. It usually comes back with the first
  // answer; if not, Find ends, or nothing would be left on the screen, not even a way back.
  useEffect(() => { if (!finding || e.pinned) return; const t = setTimeout(stop, 4000); return () => clearTimeout(t); }, [finding, !e.pinned]);

  // A link: whatever was going on makes room for it.
  useEffect(() => {
    if (s.place == null) return;
    const open = () => {
      const link = links.take();
      if (!link || (finding && link.id && engine.resolve(link.id) === engine.resolve(finding))) return;
      if (naming) named(null);
      if (finding) stop();
      fromList.current = false;
      engine.select(null); setLarge(false); setMap(false); setPicking(false); nav.popToTop();
      void alerts.open(link.id);
    };
    open();
    return links.subscribe(open);
  }, [s.place == null, finding, naming]);
  useEffect(() => {
    if (alert?.state === 'found') { const { plane: id, find } = alert; alerts.done(); select(id); if (find) point(id); }
    else if (alert?.state === 'preview' && alert.found) select(alerts.shown());
  }, [alert]);
  const preview = alert?.state === 'preview', card = alert && !(preview && alert.found) && !picking;
  function endPreview() { engine.select(null); alerts.done(); }

  // Pointing ends when it gets too fast, and does not come back by itself; the plane stays chosen.
  useEffect(() => { if (!fast) return; if (naming) named(null); if (finding) { if (!plane) { engine.select(finding); setAside(true); } stop(); } }, [fast]);

  const act = (d: Do) => ({ retry: () => engine.retry(), retryPlace: () => location.retry(), home: () => location.useHome(false), place: () => nav.navigate('Place'), showHere: () => location.showHere() })[d]();
  const status = statusOf({ where, home: config.location, access: access.status, chosenHome: s.place === 'home', feed: e.feed, network: e.network, busy: e.busy, hills: e.hills, away: e.at.away, now: e.now });
  const place = label(where, config.location);
  const items: [string, () => void][] = [s.follow === false ? ['Map', () => setMap(true)] : ['Identify', () => point(NAME)], ['Where you stand', () => nav.navigate('Place')], ['Sky timeline', () => setLarge('timeline')], ['Logbook', () => nav.navigate('Logbook')], ['Settings', () => nav.navigate('Settings')]];
  const menu = () => { const now = fast ? items.slice(1) : items; choose('', now.map(([t]) => t), (i) => now[i][1]()); };
  const gesture = useSkyGestures(sky, select, finding || naming ? null : (h) => settings.set({ heading: h }), (on) => location.setTouching(on));
  const findTitle = can === 'no' ? 'Use my location' : 'Find plane';

  const saved = spot.failed ? 'Couldn’t save. Try again.' : spot.state === 'undo' && spot.waiting ? 'Saved on this phone. Will sync when connected.' : null;
  const spotted = (style: typeof half | typeof whole) => <Btn primary={fast && spot.state === 'none'} icon={spot.state === 'none' ? 'checkmark' : undefined} title={spot.title} hint={spot.state === 'already' ? 'Opens the logbook' : undefined} onPress={() => (spot.state === 'already' ? nav.navigate('Logbook', { open: spot.id }) : spot.press())} style={style} />;
  const wide = size.fontScale >= 1.5 ? whole : half, at = where.place, note = saved ?? (fast ? 'Moving quickly · positions are approximate' : null);
  const details = data && last && fresh && (
    <FlightData plane={data} last={last} photo={photo} fresh={fresh} still={motion} from={at.kind === 'finding' ? 'home' : at.kind}
      sure={verified(e.hills) && at.kind !== 'finding' && !(at.kind !== 'picked' && at.approximate)} steady={!fast || at.kind !== 'here' || (!!where.fix && e.now - where.fix.at < 15000)}
      actions={<>{note && <T t="caption" soft accessibilityLiveRegion="polite" style={{ marginBottom: 8 }}>{note}</T>}<Pair>{say?.find && !fast && <Btn primary title={findTitle} onPress={() => { setLarge(false); point(data.id); }} style={wide} />}{spotted(wide)}</Pair></>} />
  );

  let content: ReactNode;
  if (card) content = <HomeAlert alert={alert} onMap={() => setPicking(true)} onTimeline={() => setLarge('timeline')} />;
  else if (where.unsure && where.place.kind === 'finding') {
    const m = where.unsure.accuracy, far = m < 1000 ? `${Math.ceil(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`;
    content = <Short title="Location is approximate" line={`Within about ${far}. Choose a place for a better view.`}><Btn title="Home" onPress={() => location.useHome(false)} style={half} /><Btn title="On the map" onPress={() => setPicking(true)} style={half} /><Btn primary title="Use it anyway" onPress={() => location.useAnyway()} style={half} /></Short>;
  } else if (where.place.kind === 'finding') content = <Short title="Finding your sky…" line="Contrail is waiting for your position."><Btn title="Use home" onPress={() => location.useHome(false)} style={half} /><Btn title="On the map" onPress={() => setPicking(true)} style={half} /></Short>;
  else if (!plane && e.absent) content = <Short title="Not in this sky" line={[e.absent.name, e.absent.callsign].filter(Boolean).join(' · ')}><Btn title="Back to sky" onPress={() => { engine.select(null); setMap(false); }} style={half} /></Short>;
  else if (plane && say) {
    const line = saved ?? say.detail;
    content = (
      <View style={styles.chosen}>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <PlaneHead plane={plane} photo={photo} beside={fromList.current ? 56 : 42} onPress={() => setLarge('data')} />
          {fromList.current ? <TextBtn title="Back" onPress={() => { fromList.current = false; select(null); setLarge('timeline'); }} style={styles.close} />
            : <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={() => select(null)} style={styles.close}><Icon name="xmark" size={17} /></Pressable>}
        </View>
        <View style={{ marginTop: 8 }}><Line /></View>
        <T style={{ marginTop: 16, minHeight: 46 }} accessibilityLiveRegion="polite">{say.status ? `${say.status}${/[.!]$/.test(say.status) ? '' : '.'} ${say.body}` : say.body}</T>
        <T t="support" soft={!(say.detail && say.detail === plane.reason)} amber={!!say.detail && say.detail === plane.reason && line === say.detail} style={{ marginTop: 4, minHeight: 20 }}>{line ?? ''}</T>
        <Pair style={{ marginTop: 14 }}>
          {say.find && (fast ? <Btn title="Flight data" onPress={() => setLarge('data')} style={half} /> : <Btn primary title={findTitle} onPress={() => point(plane.id)} style={half} />)}
          {say.back && <Btn title="Back to sky" onPress={() => select(null)} style={half} />}
          {spotted(half)}
        </Pair>
      </View>
    );
  } else {
    const p = e.featured, c = p && cueOf(p, { now: e.now, feed: e.feed, hills: e.hills }), none = emptyCue(e.feed, e.aircraft);
    const outside = !e.at.atHome, waiting = outside && e.feed.state === 'starting', out = outside && p?.inView;
    content = (
      <Short title={p ? p.name : waiting ? 'Looking for planes here…' : none.title} time={c?.status || out || fast ? null : c?.time} onPress={p ? () => select(p.id) : undefined}
        line={!p ? none.line : fast && e.feed.state === 'live' ? 'Identify resumes when you slow down.' : out && !c!.status ? ahead(p, heading) : [c!.status, c!.line].filter(Boolean).join(' · ')}>
        <Btn primary={fast} trailing="chevron.up" title="Sky timeline" onPress={() => setLarge('timeline')} style={half} />
        {fast ? null : outside ? e.feed.state === 'live' && e.aircraft > 0 && (s.follow === false ? <Btn primary title="Map" onPress={() => setMap(true)} style={half} /> : <Btn primary title={can === 'no' ? 'Use my location' : 'Identify'} onPress={() => point(NAME)} style={half} />)
          : p && c!.find && <Btn primary title={findTitle} onPress={() => point(p.id)} style={half} />}
      </Short>
    );
  }
  // VoiceOver turns the sky in steps, and then it stays there.
  const rotate = (by: number) => { faced.current = true; if (!manual) setPaused(true); setMoved(true); sky.following.value = false; const v = sky.view.value; sky.flyTo({ ...v, heading: wrap360(v.heading + by) }); };
  const facing = overhead ? 'Overhead' : bearingWords(heading);
  const goal = plane ?? e.featured, said = goal && cueOf(goal, { now: e.now, feed: e.feed, hills: e.hills });
  // Where to turn for it: the chosen plane always, the recommended one only while that is sure.
  const arrow = !goal || map ? null : goal.inView ? (plane || e.feed.state === 'live' ? 'plane' : null) : goal.opening && (plane || said?.aim === 'opening') ? 'opening' : null;
  const measured = (h: number) => setShort(Math.round(h) + inset.bottom);

  return (
    <View style={{ flex: 1 }}>
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} accessible accessibilityRole="adjustable" accessibilityLabel={`Sky ${overhead ? 'overhead' : `facing ${facing.toLowerCase()}`}. ${e.passes.length + e.others.length} planes`}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'recentre', label: 'Recentre' }, { name: 'planes', label: 'Show planes' }]}
          onAccessibilityAction={({ nativeEvent: { actionName: a } }) => { a === 'increment' ? rotate(15) : a === 'decrement' ? rotate(-15) : a === 'recentre' ? (!manual && setPaused(true), recentre()) : setLarge('timeline'); }}>
          {sky.kit ? <SkyCanvas sky={sky} /> : null}
        </View>
      </GestureDetector>
      {run && <Turning sky={sky} correction={s.correction} still={motion} lowPower={s.lowPower} onCompass={setCompass} onAbsent={() => setAbsent(true)} />}
      {!sky.kit && <View style={[styles.strip, { top: top + 60 }]}><T t="support">The sky couldn’t load.</T></View>}

      {mapped && !picking && (
        <Animated.View entering={FadeIn.duration(motion ? 100 : 180)} exiting={FadeOut.duration(motion ? 100 : 180)} style={StyleSheet.absoluteFill}>
          <LiveMap frame={{ width: size.width, height: size.height, top: inset.top + 58, bottom: short }} chosen={chosen} look={{ heading, fov: across }} keep={kept} paused={!!large} onSelect={select} />
        </Animated.View>
      )}
      {!finding && !naming && s.place != null && (
        <View style={StyleSheet.absoluteFill} pointerEvents={large ? 'none' : 'box-none'} accessibilityElementsHidden={!!large} importantForAccessibility={large ? 'no-hide-descendants' : 'auto'}>
          {!map && !plane && e.featured?.inView && <Follower sky={sky} id={e.featured.id} short={short} top={top}><T t="caption">{e.featured.name}</T></Follower>}
          {arrow && <Offscreen sky={sky} id={goal!.id} name={goal!.name} to={arrow === 'opening' ? goal!.opening : null} top={top} short={short} onPress={() => (plane ? recentre() : select(goal!.id))} />}
          <View style={{ position: 'absolute', top: inset.top + 8, left: 68, right: 68, alignItems: 'center' }} pointerEvents="box-none">
            <Pressable accessibilityRole="button" accessibilityLabel={`${place.text}. Where you stand`} onPress={() => nav.navigate('Place')}>
              <Glass style={styles.pill}>
                {place.icon !== 'finding' && <Icon size={14} color={AMBER} name={place.icon === 'home' ? 'house.fill' : place.icon === 'here' ? 'location.fill' : 'mappin'} />}
                <T t="label" numberOfLines={1} style={{ flexShrink: 1 }}>{place.text}</T><Icon name="chevron.down" size={11} />
              </Glass>
            </Pressable>
            {!map && <Glass style={styles.bearing}><T t="caption">{facing}</T></Glass>}
          </View>
          <Round icon={map ? 'cloud.sun' : 'map'} label={map ? 'Back to sky' : 'Map'} onPress={turnOver} style={{ position: 'absolute', top: inset.top + 8, left: 16 }} />
          <Round icon="ellipsis" label="Menu" onPress={menu} style={{ position: 'absolute', top: inset.top + 8, right: 16 }} />
          {preview ? (
            <Glass style={[styles.strip, { top: map ? inset.top + 64 : top + 11 }]}>
              <View style={{ flex: 1 }}><T t="support">View from home</T>{status && <T t="caption" soft>{status.title}</T>}</View>
              <TextBtn title={alert.before?.place.kind === 'here' ? 'Return to Here' : 'Back to sky'} onPress={endPreview} style={{ marginVertical: -8 }} />
            </Glass>
          ) : status && (
            <Glass style={[styles.strip, { top: map ? inset.top + 64 : top + 11 }]} accessibilityLiveRegion="polite">
              <View style={{ flex: 1 }}><T t="support">{status.title}</T>{status.note && <T t="caption" soft>{status.note}</T>}</View>
              {status.actions.map((a) => <TextBtn key={a.do} title={a.title} onPress={() => act(a.do)} style={{ marginVertical: -8 }} />)}
            </Glass>
          )}
          {!map && !card && <Quick control={control} compass={compass} moved={moved} bottom={short + 12} on={{ recentre, pause, resume, ask: resume, retry: resume, location: noLocation }} />}
        </View>
      )}

      {s.place == null ? <FirstRun cover={sky.cover} />
        : !finding && !naming && (
          <BottomSheet short={short} full={full} large={!!large} still={motion} cover={sky.cover} onUp={() => setLarge('timeline')} onDown={() => (large ? setLarge(false) : card ? alerts.done() : select(null))}
            header={<SheetHead title={data ? data.name : 'Sky timeline'} under={data ? callsignOf(data) : null} onDone={() => setLarge(false)} />}
            body={details ? details : <Timeline onPick={(id) => { setLarge(false); fromList.current = true; select(id); }} onFind={(id) => { setLarge(false); fromList.current = false; point(id); }} />}>
            <View onLayout={(ev) => measured(ev.nativeEvent.layout.height)}>{content}</View>
          </BottomSheet>
        )}
      {naming && <Identify sky={sky} onAllow={() => nav.navigate('Point')} onPick={named} onDone={() => named(null)} onMap={() => { named(null); setMap(true); }} number={(id, n) => <Beside key={id} sky={sky} id={id}>{n}</Beside>} />}
      {pinned && (
        <Find sky={sky} plane={pinned} guided={can === 'yes'} compass={s.follow !== false} hand={hand} spot={spot} size={size} onDone={stop}
          onFollow={() => { setHand(false); setMoved(false); }} onAllow={() => nav.navigate('Point')} />
      )}
      {picking && <Picker start={{ lat: e.location.lat, lon: e.location.lon }} onCancel={() => setPicking(false)} onPick={(p) => { location.usePoint(p); setPicking(false); if (alert) alerts.look(); }} />}
    </View>
  );
}

function Short({ title, time, line, children, onPress }: { title: string; time?: string | null; line?: string | null; children: ReactNode; onPress?: () => void }) {
  return (
    <View style={{ paddingTop: 24, paddingHorizontal: 20, paddingBottom: 12 }}>
      <Pressable accessibilityRole={onPress ? 'button' : 'text'} disabled={!onPress} onPress={onPress}>
        <View style={styles.row}>
          <T t="heading" numberOfLines={2} style={{ flex: 1 }}>{title}</T>
          {time ? <T t="heading" amber style={{ fontVariant: ['tabular-nums'] }}>{time}</T> : null}
        </View>
        <T t="support" soft style={{ marginTop: 4, minHeight: 20 }}>{line ?? ''}</T>
      </Pressable>
      <Pair style={{ marginTop: 14 }}>{children}</Pair>
    </View>
  );
}

// The one control over who turns the sky.
function Quick({ control, compass, moved, bottom, on }: { control: ReturnType<typeof motionOf>['control']; compass: Compass; moved: boolean; bottom: number; on: Record<NonNullable<ReturnType<typeof motionOf>['control']>, () => void> }) {
  const at = { position: 'absolute', left: 16, bottom } as const;
  if (control == null || (control === 'recentre' && !moved)) return null;
  if (control === 'recentre') return <Round icon="scope" label="Recentre" onPress={on.recentre} style={at} />;
  if (control === 'pause' && compass !== 'unsure') return <Round icon="location.north.fill" color={AMBER} label="Pause phone following" onPress={on.pause} style={at} />;
  const title = control === 'pause' ? 'Compass uncertain' : control === 'location' ? 'Location off' : control === 'retry' ? 'Retry compass' : 'Follow phone';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={control === 'pause' ? 'Compass uncertain. Pause phone following' : title} onPress={on[control]} style={({ pressed }) => [at, { opacity: pressed ? 0.86 : 1 }]}>
      <Glass style={styles.pill}><Icon name="location.north.fill" size={16} color={AMBER} /><T t="label" accessibilityLiveRegion="polite">{title}</T></Glass>
    </Pressable>
  );
}

function FirstRun({ cover }: { cover: SharedValue<number> }) {
  const { location } = useSession(), inset = useSafeAreaInsets(), [busy, setBusy] = useState(false);
  async function mine() {
    setBusy(true);
    const a = await location.useMine();
    if (a.status !== 'granted') settings.set({ place: 'auto' }); // asked once; home until it is allowed
  }
  return (
    <Sheet style={styles.first} onLayout={(e) => { cover.value = e.nativeEvent.layout.height; }}>
      <View style={{ padding: 20, paddingTop: 26, paddingBottom: inset.bottom + 12 }}>
        <T t="heading" accessibilityRole="header">Where you stand</T>
        <T style={{ marginTop: 12 }}>At home, Contrail uses your balcony view. Out for a walk, it shows the sky where you are.</T>
        <T style={{ marginTop: 16 }}>Turn your phone to look around. Drag the sky to pause.</T>
        <T style={{ marginTop: 16, marginBottom: 20 }}>Far from home, your server needs your coordinates to watch that sky. When you tap Spotted it, your server saves where you saw the plane if your location is reliable.</T>
        <Btn primary title="Use my location" busy={busy} onPress={mine} />
        <Btn title="Use home" onPress={() => location.useHome(true)} style={{ marginTop: 8 }} />
      </View>
    </Sheet>
  );
}

// Looking around by hand. All of it on the UI thread; React hears of a tap, and that the view was moved.
function useSkyGestures(sky: Sky, onTap: (id: string | null) => void, onLeft: ((heading: number) => void) | null, onTouch: (on: boolean) => void) {
  const ref = useRef({ onTap, onLeft, onTouch });
  ref.current = { onTap, onLeft, onTouch };
  const say = useMemo(() => ({ tap: (id: string | null) => ref.current.onTap(id), left: (h: number) => { ref.current.onTouch(false); ref.current.onLeft?.(h); }, touch: () => ref.current.onTouch(true) }), []);
  const { tap: sayTap, left: sayLeft, touch: sayTouch } = say;
  // The phone lets go of the camera where it is.
  const take = () => {
    'worklet';
    if (sky.phone.value) { const c = sky.cam.value; sky.view.value = { heading: c.heading, pitch: Math.min(90, Math.max(-8, c.pitch)), fov: c.fov }; sky.phone.value = false; }
    sky.steer.value = false; sky.turning.value = null; sky.overhead.value = false;
    sky.following.value = false; sky.fly.value = null; sky.speed.value = null;
    scheduleOnRN(sky.sayMoved);
  };
  const pan = usePanGesture({
    minDistance: 6,
    onBegin: () => { 'worklet'; sky.touched.value = true; sky.speed.value = null; scheduleOnRN(sayTouch); },
    onActivate: () => { 'worklet'; sky.busy.value += 1; take(); },
    onUpdate: (e) => { 'worklet'; sky.view.value = drag(sky.view.value, sky.frame.value, e.x, e.y, e.changeX, e.changeY); },
    onDeactivate: (e) => {
      'worklet';
      sky.busy.value = Math.max(0, sky.busy.value - 1);
      if (Math.hypot(e.velocityX, e.velocityY) > 40) sky.speed.value = { vx: e.velocityX, vy: e.velocityY, x: e.x, y: e.y, t0: -1 };
    },
    onFinalize: () => { 'worklet'; sky.touched.value = false; scheduleOnRN(sayLeft, sky.view.value.heading); },
  });
  const zoom = usePinchGesture({
    onActivate: () => { 'worklet'; sky.busy.value += 1; take(); },
    onUpdate: (e) => { 'worklet'; sky.view.value = pinch(sky.view.value, sky.frame.value, e.focalX, e.focalY, e.scaleChange); },
    onDeactivate: () => { 'worklet'; sky.busy.value = Math.max(0, sky.busy.value - 1); },
  });
  const tap = useTapGesture({
    maxDuration: 250, maxDistance: 6,
    onActivate: (e) => { 'worklet'; scheduleOnRN(sayTap, planeAt(sky.cam.value, sky.scene.value, Date.now() + sky.skew.value, e.x, e.y)); },
  });
  return useSimultaneousGestures(pan, zoom, tap);
}

// Where a plane, or the direction its pass starts in, is on the screen right now.
type Bearing = { bearing: number; elevation: number };
function spotOf(sky: Sky, id: string, to: Bearing | null) {
  'worklet';
  const s = sky.scene.value, p = s?.planes.find((x) => x.id === id), now = Date.now() + sky.skew.value;
  const d = to ? dirOf(to.bearing, to.elevation) : p ? whereAt(s!, p, now).d : null;
  return d ? (project(sky.cam.value, d[0], d[1], d[2], {}) as { x: number; y: number; ok: boolean }) : null;
}
// The name under the plane that is worth looking for; gone when it would lie over a control.
function Follower({ sky, id, short, top, children }: { sky: Sky; id: string; short: number; top: number; children: ReactNode }) {
  const { height, width } = useWindowDimensions();
  const at = useAnimatedStyle(() => {
    const q = (sky.tick.value, spotOf(sky, id, null));
    const ok = !!q && q.ok && q.y > top - 20 && q.y + 50 < height - short && q.x > 50 && q.x < width - 50;
    return { opacity: ok ? 1 : 0, transform: [{ translateX: q ? q.x - 100 : 0 }, { translateY: q ? q.y + 20 : 0 }] };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: 200, alignItems: 'center' }, at]}><Glass style={styles.tag}>{children}</Glass></Animated.View>;
}
// Identify's number beside its plane.
function Beside({ sky, id, children }: { sky: Sky; id: string; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const at = useAnimatedStyle(() => { const q = (sky.tick.value, spotOf(sky, id, null)); return { opacity: q?.ok ? 1 : 0, transform: [{ translateX: q ? (q.x > width - 60 ? q.x - 50 : q.x + 16) : 0 }, { translateY: q ? q.y - 17 : 0 }] }; });
  return <Animated.View pointerEvents="none" style={[numberBadge, { position: 'absolute', left: 0, top: 0 }, at]}>{children}</Animated.View>;
}
// The plane is out of the picture: an arrow at the edge leads to it, or to where it starts.
function Offscreen({ sky, id, name, to, top, short, onPress }: { sky: Sky; id: string; name: string; to: Bearing | null; top: number; short: number; onPress: () => void }) {
  const { height, width } = useWindowDimensions(), [out, setOut] = useState(false);
  const place = () => {
    'worklet';
    const q = (sky.tick.value, spotOf(sky, id, to)), c = sky.cam.value, lo = top + 26, hi = height - short - 38 - 56; // above the quick control
    if (!q || (q.ok && q.x > 10 && q.x < width - 10 && q.y > lo - 30 && q.y < hi + 86)) return null;
    let dx = q.x - c.cx, dy = q.y - c.cy;
    if (!q.ok) { dx = dx || 1; dy = 0; }
    const k = Math.min(Math.abs(dx) > 1 ? (width / 2 - 38) / Math.abs(dx) : 1e9, Math.abs(dy) > 1 ? (dy > 0 ? hi - c.cy : c.cy - lo) / Math.abs(dy) : 1e9);
    return { x: c.cx + dx * k, y: c.cy + dy * k, a: Math.atan2(dx, -dy) };
  };
  useAnimatedReaction(() => place() != null, (now, was) => { if (now !== was) scheduleOnRN(setOut, now); }, [id, to, top, short]);
  const at = useAnimatedStyle(() => { const p = place(); return p ? { opacity: 1, transform: [{ translateX: p.x - 22 }, { translateY: p.y - 22 }] } : { opacity: 0 }; });
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${place()?.a ?? 0}rad` }] }));
  // Its name under it, pushed in from the edge.
  const tag = useAnimatedStyle(() => { const x = place()?.x ?? width / 2; return x < 96 ? { alignItems: 'flex-start' as const, transform: [{ translateX: 96 - x }] } : x > width - 96 ? { alignItems: 'flex-end' as const, transform: [{ translateX: width - 96 - x }] } : { alignItems: 'center' as const, transform: [{ translateX: 0 }] }; });
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, at]} pointerEvents={out ? 'auto' : 'none'} accessibilityElementsHidden={!out}>
      <Pressable accessibilityRole="button" accessibilityLabel={to ? `${name} starts here. Show it` : `Show ${name}`} onPress={onPress}>
        <Glass style={styles.arrow}><Animated.View style={turn}><Icon name="arrow.up" color={AMBER} /></Animated.View></Glass>
        <Animated.View style={[{ position: 'absolute', top: 48, left: -58, width: 160 }, tag]}><Glass style={styles.tag}><T t="caption" numberOfLines={1}>{to ? 'Starts here' : name}</T></Glass></Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  chosen: { paddingTop: 24, paddingHorizontal: 20, paddingBottom: 12 },
  close: { minHeight: 30, minWidth: 30, alignItems: 'flex-end', justifyContent: 'center', alignSelf: 'flex-start' },
  pill: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6 },
  bearing: { marginTop: 6, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  tag: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
  strip: { position: 'absolute', left: 16, right: 16, borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  arrow: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  first: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderCurve: 'continuous', overflow: 'hidden' },
});
