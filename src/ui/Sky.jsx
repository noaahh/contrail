import { memo, useEffect, useMemo, useRef } from 'react';
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, LocateFixed, Sun } from 'lucide-react';
import { actions, store } from '../store.js';
import { countdown, lookFor, nextSentence, nextTitle, passWhere } from '../../core/words.js';
import { conditions } from '../conditions.js';
import { skyNow } from '../clock.js';
import { pointerWords } from '../../core/view.js';
import { isRare } from '../../core/collection.js';
import { recommend, rowsAfter } from '../../core/recommend.js';
import { stats, useStore } from './hooks.js';
import { Button, Eyebrow, cx } from './bits.jsx';

const pick = (hex) => actions.select?.(hex, { look: true });

// The pass worth looking up for (recommend.js), held steady between snapshots.
function useRecommendation(log) {
  const passes = useStore((s) => s.passes), st = stats.use(), prev = useRef(null), entries = log?.log;
  const home = useStore((s) => s.where?.atHome);
  const rec = useMemo(() => recommend(passes, { stats: home ? st : null, log: entries, prev: prev.current }), [passes, home, st, entries]);
  useEffect(() => { prev.current = rec; }, [rec]);
  return rec;
}

// What the sky looks like right now, for the empty and error states of the next card.
function skyState(s) {
  if (!s.ready) return { title: 'Looking for planes', line: 'Loading the view from where you stand.' };
  if (!s.status) return s.feedError
    ? { title: "Can't reach the planes right now", line: 'The aircraft feed is not answering. Trying again.' }
    : { title: 'Listening for planes', line: 'The first positions usually arrive within seconds.' };
  if (!s.status.count) return { title: 'A quiet sky', line: `No aircraft within ${s.status.radiusNm} nm right now.` };
  if (!s.passes.length) return { title: 'Nothing heading over you', line: `${s.status.count} planes in the area.${s.mode === 'home' ? ' Drag to look around.' : ''}` };
  return null;
}
const stateKey = (s) => { const x = skyState(s); return x && `${x.title}|${x.line}`; };

// "Next over you": the next pass in plain words, and the few after it, one line each. The pass
// worth looking up for carries its reason in amber. log: useLog(), optional, for personal reasons.
export function NextCard({ rows = 3, className, log }) {
  const empty = useStore(stateKey);
  const rec = useRecommendation(log);
  const next = useStore((s) => (!rows && rec && s.passes.find((p) => p.hex === rec.hex)) || s.passes[0]);
  const featured = !rows && rec && next?.hex === rec.hex;
  const focus = rows ? null : next?.hex ?? null;
  useEffect(() => {
    store.set({ featuredHex: focus });
    return () => store.set({ featuredHex: null });
  }, [focus]);
  if (empty) {
    const [title, line] = empty.split('|');
    return (
      <section aria-label="Next over you" className={cx('glass rounded-2xl px-[18px] py-4', className)} data-aircraft={next ? '' : undefined}>
        <Eyebrow accent>Next over you</Eyebrow>
        <h2 className="mt-1.5 text-xl font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-sm text-soft">{line}</p>
      </section>
    );
  }
  return (
    <section aria-label="Next over you" className={cx('glass overflow-hidden rounded-2xl', className)}>
      <button type="button" onClick={() => pick(next.hex)} data-aircraft=""
        className="flex w-full flex-col gap-1.5 px-[18px] pt-4 pb-3 text-left hover:bg-tint">
        <span className="flex w-full items-baseline justify-between gap-2">
          <Eyebrow accent className="shrink-0">{featured ? 'Worth a look' : 'Next over you'}</Eyebrow>
          {rec?.hex === next.hex && <span className="truncate text-xs text-amber">{rec.reason}</span>}
        </span>
        <span className="font-heading text-[22px] leading-tight font-semibold text-ink">{nextTitle(lookFor(next))}</span>
        <span className="text-sm leading-snug text-soft">{nextSentence({ ...lookFor(next), sunlit: next.sunlit && !(rec?.hex === next.hex && rec.key === 'sunlit') })}</span>
      </button>
      {rows > 0 && <PassList count={rows} rec={rec} />}
    </section>
  );
}

// The passes after the next one: who, where in your sky, when. Rare visitors in amber, and the
// recommended pass with its reason under it.
function PassList({ count, rec }) {
  const hexes = useStore((s) => rowsAfter(s.passes, count, rec?.hex).join(' '));
  if (!hexes) return null;
  return (
    <ul className="border-t border-line px-2 py-1.5" aria-label="After that">
      {hexes.split(' ').map((hex) => <PassRow key={hex} hex={hex} reason={hex === rec?.hex ? rec.reason : null} />)}
    </ul>
  );
}
const PassRow = memo(function PassRow({ hex, reason }) {
  const p = useStore((s) => s.passes.find((x) => x.hex === hex));
  const st = stats.use();
  const rare = useStore((s) => s.where?.atHome) && isRare(p?.type, st);
  if (!p) return null;
  const at = lookFor(p);
  return (
    <li>
      <button type="button" onClick={() => pick(hex)}
        className="grid min-h-11 w-full grid-cols-[minmax(0,auto)_minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-tint">
        <span className={cx('truncate font-medium', rare ? 'text-amber' : 'text-ink')}>{p.name}{rare && <span className="sr-only">, rare here</span>}</span>
        <span className="truncate text-soft">{passWhere(at)}</span>
        <span className="text-ink tabular-nums">{countdown(at.t, p.approx)}</span>
        {reason && <span className="col-span-3 truncate text-[13px] leading-snug text-amber"><span className="sr-only">Worth a look. </span>{reason}</span>}
      </button>
    </li>
  );
});

// One sentence about why the traffic is where it is. Hidden without airports or weather.
export function ConditionsPill({ className }) {
  const line = useStore((s) => conditions(s.airports, { hour: new Date(skyNow()).getHours() }));
  if (!line) return null;
  return (
    <button type="button" onClick={() => store.set({ panel: 'menu', menuSection: 'weather' })}
      className={cx('glass min-h-11 rounded-full px-4 py-2.5 text-sm text-ink', className)}>
      {line}
    </button>
  );
}

const CHEVRON = { left: ChevronLeft, right: ChevronRight, top: ChevronUp, bottom: ChevronDown };
// Planes that matter (the selected one, else the next pass) but are out of view: which way to
// turn. Tapping turns the view there.
export function Pointers({ compact }) {
  const pointers = useStore((s) => s.pointers), insets = useStore((s) => s.insets), mode = useStore((s) => s.mode);
  if (mode !== 'home') return null;
  return pointers.map((p) => {
    const Icon = CHEVRON[p.side], words = pointerWords(p);
    const mid = `calc(${insets.top}px + (100% - ${insets.top + insets.bottom}px) / 2)`;
    const place = p.side === 'left' ? { left: 12, top: mid, transform: 'translateY(-50%)' }
      : p.side === 'right' ? { right: 12 + (insets.right ?? 0), top: mid, transform: 'translateY(-50%)' }
        : p.side === 'top' ? { top: insets.top + (compact ? 70 : 84), left: '50%', transform: 'translateX(-50%)' }
          : { bottom: insets.bottom + (compact ? 24 : 90), left: '50%', transform: 'translateX(-50%)' };
    return (
      <button key={p.hex} type="button" onClick={() => actions.lookAt?.(p.hex)} style={{ position: 'absolute', ...place }}
        aria-label={`Turn to the ${p.name}, ${words}`}
        className={cx('glass flex min-h-11 items-center gap-2.5 rounded-xl px-3.5 py-2 text-sm', p.side === 'left' && 'flex-row-reverse')}>
        <span className={p.side === 'left' ? 'text-left' : 'text-right'}>
          <span className="block max-w-36 truncate font-semibold text-ink">{p.name}</span>
          <span className="text-soft">{words}</span>
        </span>
        <Icon aria-hidden="true" className="size-5 shrink-0 text-amber" strokeWidth={2.5} />
      </button>
    );
  });
}

// Back to the default view: shown only once the view has drifted (zoomed, looking steeply), or
// on the map once it was moved away from you.
export function Recentre({ className }) {
  const mode = useStore((s) => s.mode), show = useStore((s) => (s.mode === 'home' ? !!s.view?.off && !s.ambient : !!s.mapOff));
  if (!show) return null;
  return <Button className={className} onClick={() => actions.recentre?.()}><LocateFixed aria-hidden="true" className="size-4" />{mode === 'home' ? 'Reset view' : 'Back to you'}</Button>;
}

// The map's quiet notes: why there are no streets, and whose streets they are (the licence asks
// for the credit on screen).
export function MapNote({ className, style }) {
  const note = useStore((s) => s.mode === 'overview' && s.mapNote);
  if (!note) return null;
  return <p role="status" style={style} className={cx('glass pointer-events-none rounded-full px-4 py-2 text-sm text-soft', className)}>{note}</p>;
}
export function MapCredits({ className, style }) {
  const credits = useStore((s) => (s.mode === 'overview' ? s.mapCredits : null));
  if (!credits?.length) return null;
  return (
    <p style={style} className={cx('rounded-md bg-[rgb(0_0_0/0.45)] px-2 py-0.5 text-[11px] text-[rgb(255_255_255/0.8)]', className)}>
      {credits.map((c, i) => (c.href
        ? <a key={i} href={c.href} target="_blank" rel="noreferrer" className="pointer-events-auto mr-1 underline-offset-2 hover:underline">{c.text}</a>
        : <span key={i} className="mr-1">{c.text}</span>))}
    </p>
  );
}

// The horizon could not be worked out from elevation data: said once, quietly, like the empty states.
export function HorizonNote({ className }) {
  const flat = useStore((s) => s.mode === 'home' && s.horizon === 'flat' && !s.horizonNoteSeen);
  if (!flat) return null;
  return (
    <button type="button" onClick={() => store.set({ horizonNoteSeen: true })}
      className={cx('glass rounded-full px-4 py-2 text-sm text-soft', className)}>
      The hills did not load, so the horizon is flat for now.
    </button>
  );
}

export function MapBack({ className }) {
  return (
    <Button className={cx('shadow-lg', className)} onClick={() => actions.setMode?.('home')}>
      <ArrowLeft aria-hidden="true" className="size-4" />Back to your view
    </Button>
  );
}

// While the view watches a plane by itself (ambient.js): which one, and how to take over.
export function AmbientNote({ className }) {
  const a = useStore((s) => s.ambient);
  if (!a) return null;
  return (
    <p role="status" className={cx('glass pointer-events-none rounded-full px-4 py-2 text-sm text-soft', className)}>
      Watching the <span className="text-ink">{a.name}</span>. Touch anything to take over.
    </p>
  );
}

// The whole app failed to start: say so plainly, in the middle.
export function Fatal() {
  const error = useStore((s) => s.error);
  if (!error) return null;
  return (
    <div role="alert" className="glass-panel absolute top-1/2 left-1/2 w-[min(92vw,420px)] -translate-1/2 rounded-2xl p-6" data-interactive>
      <Sun aria-hidden="true" className="mb-3 size-6 text-amber" />
      <h2 className="text-xl font-semibold">The sky view could not start</h2>
      <p className="mt-2 text-sm text-soft">{error}</p>
      <p className="mt-2 text-sm text-soft">Try reloading, or another browser.</p>
    </div>
  );
}
