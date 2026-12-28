import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Drawer } from 'vaul';
import { BookOpen, History, Menu as MenuIcon } from 'lucide-react';
import { actions, setSetting, store } from './store.js';
import { themeVars } from '../core/theme.js';
import { useLog, useLow, useOccupied, useSkyFirst, useStore, useWide } from './ui/hooks.js';
import { Button, cx } from './ui/bits.jsx';
import { AmbientNote, ConditionsPill, Fatal, HorizonNote, MapBack, MapCredits, MapNote, NextCard, Pointers, Recentre } from './ui/Sky.jsx';
import { HorizonStrip, STRIP_H } from './ui/HorizonStrip.jsx';
import { RadarDisc } from './ui/RadarDisc.jsx';
import { PlaneCard } from './ui/PlaneCard.jsx';
import { Menu } from './ui/Menu.jsx';
import { Timeline, TonightPanel } from './ui/Tonight.jsx';
import { CollectionPanel, SeenOnMap } from './ui/Collection.jsx';
import { Outside } from './ui/Outside.jsx';
import { PickPlace } from './ui/Place.jsx';
import { HomeAlert, ViewedFrom } from './ui/HomeAlert.jsx';
import { homeAlert } from './home-alert.js';
import { AreaNav } from './ui/AreaNav.jsx';
import { FlownPanel, HeardPanel, LayerChoice } from './ui/Flown.jsx';
import { hideFlown } from './flown.js';
import { hideHeard } from './heard.js';
import { watchArea } from './area.js';

const AREAS = { archive: lazy(() => import('./archive/Archive.jsx')), station: lazy(() => import('./station/Station.jsx')) };

const open = (panel) => () => store.set({ panel: store.get().panel === panel ? null : panel, menuSection: null });

// The window: the map full bleed, or the sky on a phone, a few quiet controls at the edges, one question at a time.
export default function App() {
  const log = useLog(), wide = useWide(), seenAt = useStore((s) => s.seenAt);
  useOccupied();
  const lowPower = useStore((s) => s.settings.lowPower);
  useEffect(() => { document.documentElement.classList.toggle('low-power', lowPower); }, [lowPower]);
  // The overlay follows the light outside (theme.js); the scene works out the phase.
  const phase = useStore((s) => s.sun?.phase ?? 'night');
  useEffect(() => {
    const root = document.documentElement, vars = themeVars(phase);
    root.dataset.phase = phase;
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', vars['--page']);
  }, [phase]);
  useEffect(watchArea, []);
  useEffect(() => {
    const key = (e) => { if (e.key !== 'Escape' || store.get().panel || store.get().seenAt) return; if (store.get().selectedHex) actions.deselect?.(); else if (store.get().flown) hideFlown(); else if (store.get().heard) hideHeard(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  return (
    <>
      {seenAt ? <SeenOnMap at={seenAt} /> : wide ? <Desktop log={log} /> : <Phone log={log} />}
      <HomeAlert log={log} wide={wide} />
      <Fatal />
      <Simulated />
    </>
  );
}

// On top of everything, always: these planes are not in the sky.
function Simulated() {
  const on = useStore((s) => s.simulated);
  useEffect(() => { if (on) document.title = `Simulated · ${document.title}`; }, [on]);
  return on ? <p role="note" className="pointer-events-none fixed top-0 left-1/2 z-50 -translate-x-1/2 rounded-b-lg bg-amber px-3 py-0.5 text-xs font-semibold whitespace-nowrap text-[#1b2230]">Simulated planes</p> : null;
}

function Desktop({ log }) {
  const mode = useStore((s) => s.mode), panel = useStore((s) => s.panel), selected = useStore((s) => !!s.selected), Area = AREAS[useStore((s) => s.area)];
  const flown = useStore((s) => !!s.flown), heard = useStore((s) => !!s.heard), one = useStore((s) => !!s.flown?.one); // one: a day in the past, nothing live beside it
  const sky = useSkyFirst(), low = useLow(), strip = useStore((s) => s.settings.strip) && !sky && !low && !one, below = strip ? STRIP_H + 36 : 24; // px taken at the bottom
  useEffect(() => store.set({ insets: { top: 0, bottom: below, rest: below, right: panel && panel !== 'outside' ? 420 : 0 }, covered: panel === 'outside' || !!Area }), [panel, Area, below]);
  if (Area) return <Suspense><Area /></Suspense>;
  return (
    <>
      <AreaNav className="absolute top-6 left-6 w-[340px]" />
      <div className={cx('absolute top-[84px] left-6 w-[340px]', selected && panel && 'max-[1220px]:hidden', selected && 'max-[790px]:hidden')}>{flown ? <FlownPanel /> : heard ? <HeardPanel /> : <NextCard log={log} />}</div>
      {selected
        ? <div data-interactive className="glass absolute top-6 w-[380px] overflow-y-auto rounded-2xl" style={{ right: panel ? 444 : 24, maxHeight: `calc(100% - ${below + 24 + 56}px)` }}><PlaneCard log={log} /></div>
        : !panel && <ConditionsPill className="absolute top-6 right-6 max-w-[min(520px,calc(100%-420px))] text-left" />}
      <Pointers />
      <AmbientNote className="absolute bottom-7 left-1/2 -translate-x-1/2" />
      <HorizonNote className="absolute bottom-7 left-1/2 -translate-x-1/2" />
      <MapNote className="absolute left-1/2 -translate-x-1/2" style={{ bottom: below + 4 }} />
      <MapCredits className="absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap" />
      <ViewedFrom className="absolute top-6 left-1/2 -translate-x-1/2" />
      {strip && <HorizonStrip className="absolute bottom-6 left-6" style={{ right: panel ? 444 : 24 }} />}
      <div className="absolute left-6 flex items-center gap-3" style={{ bottom: below }}>
        {mode === 'home' && !low && <RadarDisc size={148} />}
        <Recentre />
      </div>
      <nav aria-label="More" className={cx('absolute flex gap-2', panel ? 'right-[444px]' : 'right-6')} style={{ bottom: below }}>
        {!sky && <LayerChoice />}
        {!sky && !low && !one && <Button aria-pressed={strip} onClick={() => setSetting('strip', !strip)}>Horizon</Button>}
        <Button aria-pressed={panel === 'tonight'} onClick={open('tonight')}>Sky timeline</Button>
        <Button aria-pressed={panel === 'collection'} onClick={open('collection')}>Logbook</Button>
        <Button aria-label="Menu" aria-pressed={panel === 'menu'} className="px-3.5" onClick={open('menu')}><MenuIcon className="size-5" /></Button>
      </nav>
      {panel === 'tonight' && <TonightPanel log={log} wide />}
      {panel === 'collection' && <CollectionPanel log={log} wide />}
      {panel === 'menu' && <Menu wide />}
      {panel === 'outside' && <Outside log={log} />}
      <PickPlace />
    </>
  );
}

// Phones: the sky with a bottom sheet. It peeks with the next pass, holds the plane card while a
// plane is selected, and pulled all the way up it shows the timeline. Pulled up it covers the sky, which
// then stops idle rendering (store `covered`).
const PEEK = 236, SNAPS = [`${PEEK}px`, 0.64, 0.94];
function Phone({ log }) {
  const mode = useStore((s) => s.mode), panel = useStore((s) => s.panel), selectedHex = useStore((s) => s.selectedHex);
  const alert = useStore((s) => s.alert?.state), preview = alert === 'preview', sheet = !!alert && !preview && alert !== 'picking' && alert !== 'home'; // the alert's sheet is over this one
  const [snap, setSnap] = useState(SNAPS[0]);
  useEffect(() => setSnap(selectedHex && !sheet ? SNAPS[1] : SNAPS[0]), [selectedHex, sheet]);
  useEffect(() => { if (panel === 'tonight') { setSnap(SNAPS[2]); store.set({ panel: null }); } }, [panel]);
  // The next pass and the timeline each open at their top. The plane card has its own scroller, by its key.
  const scroller = useRef(null), peeking = snap === SNAPS[0];
  useLayoutEffect(() => { if (!selectedHex) scroller.current?.scrollTo(0, 0); }, [peeking]);
  const full = panel === 'menu' || panel === 'collection' || panel === 'outside';
  // The sky's visible part is above the sheet: with a plane's card open, that plane is framed there.
  useEffect(() => store.set({
    insets: { top: 64, bottom: typeof snap === 'number' ? Math.round(innerHeight * snap) : PEEK + 8, rest: PEEK + 8 }, covered: snap === SNAPS[2] || full,
  }), [snap, full]);
  useEffect(() => () => store.set({ covered: false }), []);
  return (
    <>
      <div className="safe-top absolute inset-x-3 top-3 flex items-start gap-2">
        <ConditionsPill className="min-w-0 flex-1 truncate text-center" />
        <Button aria-label="Menu" className="ml-auto size-11 shrink-0 px-0" onClick={open('menu')}><MenuIcon className="size-5" /></Button>
      </div>
      {snap !== SNAPS[2] && !full && !sheet && <Pointers compact />}
      <ViewedFrom className="absolute inset-x-3" style={{ top: 'calc(64px + env(safe-area-inset-top))' }} />
      <AmbientNote className="absolute inset-x-6 top-[100px] text-center text-[13px]" />
      <HorizonNote className="absolute inset-x-6 top-[100px] text-center text-[13px]" />
      <MapCredits className="absolute right-3 max-w-[calc(100%-24px)] truncate" style={{ top: 'calc(62px + env(safe-area-inset-top))' }} />
      <MapNote className="absolute inset-x-6 top-[96px] text-center text-[13px]" />
      {!sheet && <div className="absolute inset-x-3.5 flex items-end justify-between gap-2" style={{ bottom: PEEK + 14 }}>
        <div className="flex items-end gap-2">{mode === 'home' ? <RadarDisc size={92} /> : <MapBack />}<Recentre className="px-3" /></div>
        {preview
          ? <Button variant="amber" className="min-h-12 rounded-[14px] px-4" onClick={homeAlert.checkHere}>Use my location</Button>
          : <Button variant="amber" className="min-h-12 rounded-[14px] px-4" onClick={open('outside')}>I'm outside</Button>}
      </div>}
      <Drawer.Root open modal={false} dismissible={false} snapPoints={SNAPS} activeSnapPoint={snap} setActiveSnapPoint={setSnap}>
        <Drawer.Portal>
          <Drawer.Content aria-describedby={undefined}
            className="sheet fixed inset-x-0 bottom-0 z-10 flex h-full flex-col rounded-t-[20px] border-t border-line text-ink outline-none">
            <Drawer.Title className="sr-only">{selectedHex ? 'The selected plane' : 'Next over you and sky timeline'}</Drawer.Title>
            <div aria-hidden="true" className="mx-auto mt-2.5 mb-1 h-1 w-10 shrink-0 rounded-full bg-[rgb(255_255_255/0.4)]" />
            {/* At its lowest a finger moves the sheet: the browser would take the drag for a scroll and cancel it. */}
            <div key={selectedHex ?? 'sky'} ref={scroller} className={cx('min-h-0 flex-1 overflow-y-auto pb-8', peeking && 'touch-none')} style={{ maxHeight: typeof snap === 'number' ? `calc(${snap * 100}dvh - 18px)` : PEEK - 18 }}>
              {selectedHex
                ? <PlaneCard log={log} />
                : <div className="px-2">
                  {snap === SNAPS[0] && <NextCard log={log} rows={0} className="!bg-transparent ![backdrop-filter:none]" />}
                  <nav className="mx-2 flex items-center justify-between border-t border-line pt-1" aria-label="Explore">
                    <Button variant="plain" className="px-2" onClick={() => setSnap(snap === SNAPS[0] ? SNAPS[2] : SNAPS[0])}>
                      <History className="size-4 text-amber" aria-hidden="true" />{snap === SNAPS[0] ? 'Sky timeline' : 'Back to sky'}
                    </Button>
                    <Button variant="plain" className="px-2" onClick={open('collection')}>
                      <BookOpen className="size-4 text-amber" aria-hidden="true" />Logbook
                    </Button>
                  </nav>
                  {snap !== SNAPS[0] && <div className="px-2.5 pt-2"><Timeline log={log} /></div>}
                </div>}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      {panel === 'menu' && <Menu />}
      {panel === 'collection' && <CollectionPanel log={log} />}
      {panel === 'outside' && <Outside log={log} />}
      <PickPlace />
    </>
  );
}
