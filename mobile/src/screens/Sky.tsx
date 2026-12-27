import { useIsFocused, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, useAnimatedReaction, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { project, unproject } from '@core/projection.js';
import { useEngine, useLocation, useSession } from '../state/session';
import { settings, useSettings } from '../state/settings';
import { usePhoto } from '../state/usePhoto';
import { useSpot } from '../state/useSpot';
import { Find } from '../find/Find';
import { Identify, numberBadge } from '../find/Identify';
import { label, pointing, quick } from '../lib/place';
import { LiveMap, type Kept } from '../map/LiveMap';
import { Picker } from '../map/Picker';
import { cueOf, emptyCue, rowTime, whileQuick, type Plane } from '../passes/cue';
import { ahead, bearingWords, statusOf, type Do } from '../passes/status';
import { drag, pinch, type View as Look } from '../sky/camera';
import { planeAt, whereAt } from '../sky/paint';
import { SkyCanvas } from '../sky/SkyCanvas';
import { useSky, type Sky } from '../sky/useSky';
import { BottomSheet } from '../ui/BottomSheet';
import { Btn, Glass, half, Icon, Line, Pair, Round, Sheet, SheetHead, T, TextBtn, useReduced } from '../ui/kit';
import { AMBER } from '../ui/theme';
import { FlightData, PlaneHead } from './FlightData';
import { choose } from './Place';

// then: what to do once back here, from a sheet.
export type Routes = { Sky: { then?: 'map' | 'pick' } | undefined; SeenHere: { lat: number; lon: number; when: string }; Place: undefined; Point: { naming: true } | undefined; Logbook: { open?: string } | undefined; Settings: undefined };

const NAME = 'identify'; // instead of a plane's id: no plane yet
// The root: the sky, the sheet with the next plane or the chosen one, and Find in their place.
export function SkyScreen() {
  const session = useSession(), { engine, location, config, clock } = session, e = useEngine(), { where, access } = useLocation(), s = useSettings();
  const nav = useNavigation<NativeStackNavigationProp<Routes>>(), { params } = useRoute<RouteProp<Routes, 'Sky'>>(), focused = useIsFocused(), inset = useSafeAreaInsets(), size = useWindowDimensions(), { motion } = useReduced();
  const top = inset.top + 8 + 44 + 6 + 26, full = size.height - inset.top - 8;
  const [large, setLarge] = useState<false | 'timeline' | 'data'>(false), [moved, setMoved] = useState(false), [finding, setFinding] = useState<string | null>(null), [naming, setNaming] = useState(false), [hand, setHand] = useState(false);
  const [map, setMap] = useState(false), [picking, setPicking] = useState(false), kept = useRef<Kept>(null);
  const [short, setShort] = useState(156 + inset.bottom), [heading, setHeading] = useState(s.heading);

  const faced = useRef(false), before = useRef<Look | null>(null), back = useRef<Look | null>(null), pending = useRef<string | null>(null), fromList = useRef(false);
  const sky = useSky(session, size, {
    top, heading: s.heading, still: motion, lowPower: s.lowPower,
    onMoved: () => { faced.current = true; before.current = null; setMoved(true); if (finding) setHand(true); },
    onGaze: (d) => { engine.setGaze(d); setHeading(((Math.atan2(d[0], d[1]) * 180) / Math.PI + 360) % 360); },
  });
  const plane = e.selected, fast = quick(where), cue = plane ? cueOf(plane, { now: e.now, feed: e.feed, hills: e.hills }) : null, say = cue && fast ? whileQuick(cue) : cue;
  const pinned = finding ? e.pinned : null, spot = useSpot(pinned ?? plane), data = large === 'data' ? plane : null, photo = usePhoto(plane, !!data);
  const chosen = finding ?? plane?.id ?? null, inView = !!plane?.inView;
  useEffect(() => { sky.chosen.value = chosen; }, [chosen]);
  const mapped = map && !finding && !naming && s.place != null; // the map is what you see
  useEffect(() => { sky.covered.value = !!large || mapped || picking; }, [large, mapped, picking]);
  useEffect(() => { if (!params?.then) return; params.then === 'map' ? setMap(true) : setPicking(true); nav.setParams({ then: undefined }); }, [params?.then]);

  const aim = (p: Plane) => (p.inView || !p.opening ? p.now : p.opening);
  const show = (p: Plane, bottom: number) => { const a = aim(p); sky.face(a.bearing, a.elevation, bottom, p.inView); };
  // The first plane worth looking for is where the view starts, unless you looked elsewhere already.
  useEffect(() => { if (!faced.current && e.featured && s.place) { faced.current = true; show(e.featured, short); } }, [e.featured?.id, s.place]);
  // A plane chosen behind the hills comes out: from then on the view follows it.
  useEffect(() => { if (plane && inView && !moved && !finding) sky.following.value = true; }, [inView]);

  function select(id: string | null) {
    if (finding || naming) return;
    if (!id) { if (!plane) return; engine.select(null); sky.following.value = false; if (before.current && !moved) sky.flyTo(before.current); before.current = null; return; }
    if (!plane) before.current = { ...sky.view.value };
    engine.select(id);
    const p = engine.get().selected;
    setMoved(false);
    if (p) show(p, 252 + inset.bottom);
  }
  // From above and back: the sky then shows the plane chosen on the map, or where it is hidden.
  function turnOver() { if (map && plane) { setMoved(false); show(plane, short); } setMap(!map); }
  // How much of the horizon the sky shows from edge to edge.
  const across = useMemo(() => { const c = sky.cam.value, y = c.cy, a = unproject(c, 0, y), b = unproject(c, size.width, y); return (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI; }, [mapped]);
  function recentre() { const p = plane ?? e.featured; setMoved(false); if (p) show(p, short); else sky.face(heading, 23, short); }

  // --- Find ---
  const can = pointing(where, config.location);
  const tooFast = () => quick(location.get().where);
  function point(id: string) {
    if (tooFast()) return;
    if (can === 'no') { void location.useMine(); return; }
    if (can === 'ask' && s.follow !== false && Platform.OS === 'ios') {
      Alert.alert('Are you at home?', 'Directions are worked out from there.', [{ text: 'I’m at home', onPress: () => { location.atHome(); consent(id); } }, { text: 'Use my location', onPress: () => void location.useMine() }, { text: 'Cancel', style: 'cancel' }]);
      return;
    }
    consent(id);
  }
  // Also when the compass was chosen but iOS was never asked for what it needs.
  function consent(id: string) {
    const f = settings.get().follow, unknown = location.get().access.status === 'unknown';
    if (id === NAME ? !f || unknown : f == null || (f && unknown)) { pending.current = id; nav.navigate('Point', id === NAME ? { naming: true } : undefined); } else begin(id);
  }
  const begin = (id: string) => { if (!tooFast()) id === NAME ? identify() : start(id); };
  useEffect(() => { const id = pending.current; if (focused && id) { pending.current = null; if (id === NAME ? settings.get().follow : settings.get().follow != null) begin(id); } }, [focused]);
  function identify() {
    engine.select(null);
    back.current = { ...sky.view.value };
    sky.fly.value = null; sky.speed.value = null; sky.following.value = false; sky.finding.value = true;
    setNaming(true);
  }
  // Done goes back to the view from before; a plane that was picked stays where the phone saw it.
  function named(id: string | null) {
    land(); setNaming(false);
    if (id) { engine.select(id); setMoved(false); sky.following.value = true; } else if (back.current) sky.flyTo(back.current);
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
    sky.phone.value = false; sky.attitude.value = null; sky.held.value = null; sky.mark.value = null; sky.finding.value = false; sky.alone.value = false;
  }
  function stop() {
    land();
    engine.pin(null); setFinding(null); setHand(false); setMoved(false);
    if (back.current) sky.flyTo(back.current);
    // What you were looking for stays chosen, so the view and the sheet are about the same plane.
    if (plane) sky.following.value = plane.inView;
  }

  // Pointing ends when it gets too fast, and does not come back by itself; the plane stays chosen.
  useEffect(() => { if (!fast) return; pending.current = null; if (naming) named(null); if (finding) { if (!plane) engine.select(finding); stop(); } }, [fast]);

  const act = (d: Do) => ({ retry: () => engine.retry(), retryPlace: () => location.retry(), home: () => location.useHome(false), place: () => nav.navigate('Place'), showHere: () => location.showHere() })[d]();
  const status = statusOf({ where, home: config.location, access: access.status, chosenHome: s.place === 'home', feed: e.feed, network: e.network, busy: e.busy, hills: e.hills, away: e.at.away, now: e.now });
  const place = label(where, config.location);
  const items: [string, () => void][] = [['Identify', () => point(NAME)], ['Where you stand', () => nav.navigate('Place')], ['Sky timeline', () => setLarge('timeline')], ['Logbook', () => nav.navigate('Logbook')], ['Settings', () => nav.navigate('Settings')]];
  const menu = () => { const now = fast ? items.slice(1) : items; choose('', now.map(([t]) => t), (i) => now[i][1]()); };
  const gesture = useSkyGestures(sky, select, finding || naming ? null : (h) => settings.set({ heading: h }), (on) => location.setTouching(on));
  const findTitle = can === 'no' ? 'Use my location' : 'Find plane';

  let content: ReactNode;
  if (where.unsure && where.place.kind === 'finding') {
    const m = where.unsure.accuracy, far = m < 1000 ? `${Math.ceil(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`;
    content = <Short title="Location is approximate" line={`Within about ${far}. Choose a place for a better view.`}><Btn title="Home" onPress={() => location.useHome(false)} style={half} /><Btn title="On the map" onPress={() => setPicking(true)} style={half} /><Btn primary title="Use it anyway" onPress={() => location.useAnyway()} style={half} /></Short>;
  } else if (where.place.kind === 'finding') content = <Short title="Finding your sky…" line="Contrail is waiting for your position."><Btn title="Use home" onPress={() => location.useHome(false)} style={half} /><Btn title="On the map" onPress={() => setPicking(true)} style={half} /></Short>;
  else if (!plane && e.absent) content = <Short title="Not in this sky" line={[e.absent.name, e.absent.callsign].filter(Boolean).join(' · ')}><Btn title="Back to sky" onPress={() => { engine.select(null); setMap(false); }} style={half} /></Short>;
  else if (plane && say) {
    const line = spot.failed ? 'Couldn’t save. Try again.' : spot.state === 'undo' && spot.waiting ? 'Saved on this phone. Will sync when connected.' : say.detail;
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
          <Btn primary={fast && spot.state === 'none'} icon={spot.state === 'none' ? 'checkmark' : undefined} title={spot.title} hint={spot.state === 'already' ? 'Opens the logbook' : undefined} onPress={() => (spot.state === 'already' ? nav.navigate('Logbook', { open: spot.id }) : spot.press())} style={half} />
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
        {fast ? null : outside ? e.feed.state === 'live' && e.aircraft > 0 && <Btn primary title={can === 'no' ? 'Use my location' : 'Identify'} onPress={() => point(NAME)} style={half} />
          : p && c!.find && <Btn primary title={findTitle} onPress={() => point(p.id)} style={half} />}
      </Short>
    );
  }
  const measured = (h: number) => setShort(Math.round(h) + inset.bottom);

  return (
    <View style={{ flex: 1 }}>
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} accessible accessibilityRole="image" accessibilityLabel={`The sky, facing ${bearingWords(heading).toLowerCase()}. ${e.passes.length + e.others.length} planes. Open Sky timeline for a list.`}>
          {sky.kit ? <SkyCanvas sky={sky} /> : null}
        </View>
      </GestureDetector>
      {!sky.kit && <View style={[styles.strip, { top: top + 60 }]}><T t="support">The sky couldn’t load.</T></View>}

      {mapped && !picking && (
        <Animated.View entering={FadeIn.duration(motion ? 100 : 180)} exiting={FadeOut.duration(motion ? 100 : 180)} style={StyleSheet.absoluteFill}>
          <LiveMap frame={{ width: size.width, height: size.height, top: inset.top + 58, bottom: short }} chosen={chosen} look={{ heading, fov: across }} keep={kept} paused={!!large} onSelect={select} />
        </Animated.View>
      )}
      {!finding && !naming && s.place != null && (
        <View style={StyleSheet.absoluteFill} pointerEvents={large ? 'none' : 'box-none'} accessibilityElementsHidden={!!large} importantForAccessibility={large ? 'no-hide-descendants' : 'auto'}>
          {!map && !plane && e.featured?.inView && <Follower sky={sky} id={e.featured.id} short={short} top={top}><T t="caption">{e.featured.name}</T></Follower>}
          {!map && plane && <Offscreen sky={sky} id={plane.id} opening={!plane.inView} top={top} short={short} onPress={recentre} />}
          <View style={{ position: 'absolute', top: inset.top + 8, left: 68, right: 68, alignItems: 'center' }} pointerEvents="box-none">
            <Pressable accessibilityRole="button" accessibilityLabel={`${place.text}. Where you stand`} onPress={() => nav.navigate('Place')}>
              <Glass style={styles.pill}>
                {place.icon !== 'finding' && <Icon size={14} color={AMBER} name={place.icon === 'home' ? 'house.fill' : place.icon === 'here' ? 'location.fill' : 'mappin'} />}
                <T t="label" numberOfLines={1} style={{ flexShrink: 1 }}>{place.text}</T><Icon name="chevron.down" size={11} />
              </Glass>
            </Pressable>
            {!map && <Glass style={styles.bearing}><T t="caption">{bearingWords(heading)}</T></Glass>}
          </View>
          <Round icon={map ? 'cloud.sun' : 'map'} label={map ? 'Back to sky' : 'Map'} onPress={turnOver} style={{ position: 'absolute', top: inset.top + 8, left: 16 }} />
          <Round icon="ellipsis" label="Menu" onPress={menu} style={{ position: 'absolute', top: inset.top + 8, right: 16 }} />
          {status && (
            <Glass style={[styles.strip, { top: map ? inset.top + 64 : top + 11 }]} accessibilityLiveRegion="polite">
              <View style={{ flex: 1 }}><T t="support">{status.title}</T>{status.note && <T t="caption" soft>{status.note}</T>}</View>
              {status.actions.map((a) => <TextBtn key={a.do} title={a.title} onPress={() => act(a.do)} style={{ marginVertical: -8 }} />)}
            </Glass>
          )}
          {!map && moved && <Round icon="scope" label="Recentre" onPress={recentre} style={{ position: 'absolute', left: 16, bottom: short + 12 }} />}
        </View>
      )}

      {s.place == null ? <FirstRun cover={sky.cover} />
        : !finding && !naming && (
          <BottomSheet short={short} full={full} large={!!large} still={motion} cover={sky.cover} onUp={() => setLarge('timeline')} onDown={() => (large ? setLarge(false) : select(null))}
            header={<SheetHead title={data ? data.name : 'Sky timeline'} onDone={() => setLarge(false)} />}
            body={data ? <FlightData plane={data} photo={photo} /> : <Upcoming onPick={(id) => { setLarge(false); fromList.current = true; select(id); }} />}>
            <View onLayout={(ev) => measured(ev.nativeEvent.layout.height)}>{content}</View>
          </BottomSheet>
        )}
      {naming && <Identify sky={sky} onPick={named} onDone={() => named(null)} onMap={() => { named(null); setMap(true); }} number={(id, n) => <Beside key={id} sky={sky} id={id}>{n}</Beside>} />}
      {pinned && (
        <Find sky={sky} plane={pinned} guided={can === 'yes'} compass={s.follow === true} hand={hand} spot={spot} size={size} onDone={stop}
          onFollow={() => { setHand(false); setMoved(false); }} />
      )}
      {picking && <Picker start={{ lat: e.location.lat, lon: e.location.lon }} onCancel={() => setPicking(false)} onPick={(p) => { location.usePoint(p); setPicking(false); }} />}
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
        <T style={{ marginTop: 16, marginBottom: 20 }}>Far from home, your server needs your coordinates to watch that sky. When you tap Spotted it, your server saves where you saw the plane if your location is reliable.</T>
        <Btn primary title="Use my location" busy={busy} onPress={mine} />
        <Btn title="Use home" onPress={() => location.useHome(true)} style={{ marginTop: 8 }} />
      </View>
    </Sheet>
  );
}

// What comes over, soonest first, then everything else in view: also the way to every plane without seeing the picture.
function Upcoming({ onPick }: { onPick: (id: string) => void }) {
  const { engine } = useSession(), e = useEngine(), inset = useSafeAreaInsets(), touching = useRef(false), order = useRef<string[]>([]);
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
      <T t="support" soft style={styles.note}>{e.at.atHome ? 'Over home.' : 'Upcoming here · estimated from live tracks.'} Times are estimates. Planes can turn.</T>
      {first.map(row)}
      {!first.length && <T soft style={styles.note}>{e.feed.state === 'starting' ? 'Checking the sky…' : e.feed.state === 'offline' ? 'Your sky comes back when you reconnect.' : sure ? 'No passes coming up.' : 'Checking what will clear the hills…'}</T>}
      {rest.length > 0 && <T t="label" soft accessibilityRole="header" style={{ marginHorizontal: 20, marginTop: 24 }}>Also in the sky</T>}
      {rest.map(row)}
    </ScrollView>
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
    sky.following.value = false; sky.fly.value = null; sky.speed.value = null;
    scheduleOnRN(sky.sayMoved);
  };
  const pan = usePanGesture({
    minDistance: 6,
    onBegin: () => { 'worklet'; sky.speed.value = null; scheduleOnRN(sayTouch); },
    onActivate: () => { 'worklet'; sky.busy.value += 1; take(); },
    onUpdate: (e) => { 'worklet'; sky.view.value = drag(sky.view.value, sky.frame.value, e.x, e.y, e.changeX, e.changeY); },
    onDeactivate: (e) => {
      'worklet';
      sky.busy.value = Math.max(0, sky.busy.value - 1);
      if (Math.hypot(e.velocityX, e.velocityY) > 40) sky.speed.value = { vx: e.velocityX, vy: e.velocityY, x: e.x, y: e.y, t0: -1 };
    },
    onFinalize: () => { 'worklet'; scheduleOnRN(sayLeft, sky.view.value.heading); },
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

// Where a plane, or the place its pass starts, is on the screen right now.
function spotOf(sky: Sky, id: string, opening: boolean) {
  'worklet';
  const s = sky.scene.value, p = s?.planes.find((x) => x.id === id), now = Date.now() + sky.skew.value;
  const d = opening ? (s?.opening?.id === id ? s.opening.dir : null) : p ? whereAt(s!, p, now).d : null;
  return d ? (project(sky.cam.value, d[0], d[1], d[2], {}) as { x: number; y: number; ok: boolean }) : null;
}
// The name under the plane that is worth looking for; gone when it would lie over a control.
function Follower({ sky, id, short, top, children }: { sky: Sky; id: string; short: number; top: number; children: ReactNode }) {
  const { height, width } = useWindowDimensions();
  const at = useAnimatedStyle(() => {
    const q = (sky.tick.value, spotOf(sky, id, false));
    const ok = !!q && q.ok && q.y > top - 20 && q.y + 50 < height - short && q.x > 50 && q.x < width - 50;
    return { opacity: ok ? 1 : 0, transform: [{ translateX: q ? q.x - 100 : 0 }, { translateY: q ? q.y + 20 : 0 }] };
  });
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top: 0, width: 200, alignItems: 'center' }, at]}><Glass style={styles.tag}>{children}</Glass></Animated.View>;
}
// Identify's number beside its plane.
function Beside({ sky, id, children }: { sky: Sky; id: string; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const at = useAnimatedStyle(() => { const q = (sky.tick.value, spotOf(sky, id, false)); return { opacity: q?.ok ? 1 : 0, transform: [{ translateX: q ? (q.x > width - 60 ? q.x - 50 : q.x + 16) : 0 }, { translateY: q ? q.y - 17 : 0 }] }; });
  return <Animated.View pointerEvents="none" style={[numberBadge, { position: 'absolute', left: 0, top: 0 }, at]}>{children}</Animated.View>;
}
// The chosen plane is out of the picture: an arrow at the edge leads back to it.
function Offscreen({ sky, id, opening, top, short, onPress }: { sky: Sky; id: string; opening: boolean; top: number; short: number; onPress: () => void }) {
  const { height, width } = useWindowDimensions(), [out, setOut] = useState(false);
  const place = () => {
    'worklet';
    const q = (sky.tick.value, spotOf(sky, id, opening)), c = sky.cam.value, lo = top + 26, hi = height - short - 38;
    if (!q || (q.ok && q.x > 10 && q.x < width - 10 && q.y > lo - 30 && q.y < hi + 30)) return null;
    let dx = q.x - c.cx, dy = q.y - c.cy;
    if (!q.ok) { dx = dx || 1; dy = 0; }
    const k = Math.min(Math.abs(dx) > 1 ? (width / 2 - 38) / Math.abs(dx) : 1e9, Math.abs(dy) > 1 ? (dy > 0 ? hi - c.cy : c.cy - lo) / Math.abs(dy) : 1e9);
    return { x: c.cx + dx * k, y: c.cy + dy * k, a: Math.atan2(dx, -dy) };
  };
  useAnimatedReaction(() => place() != null, (now, was) => { if (now !== was) scheduleOnRN(setOut, now); }, [id, opening, top, short]);
  const at = useAnimatedStyle(() => { const p = place(); return p ? { opacity: 1, transform: [{ translateX: p.x - 22 }, { translateY: p.y - 22 }] } : { opacity: 0 }; });
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${place()?.a ?? 0}rad` }] }));
  return (
    <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, at]} pointerEvents={out ? 'auto' : 'none'} accessibilityElementsHidden={!out}>
      <Pressable accessibilityRole="button" accessibilityLabel="Show the chosen plane" onPress={onPress}>
        <Glass style={styles.arrow}><Animated.View style={turn}><Icon name="arrow.up" color={AMBER} /></Animated.View></Glass>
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
  note: { paddingHorizontal: 20, paddingVertical: 8 },
});
