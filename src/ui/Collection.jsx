import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, Star } from 'lucide-react';
import { actions, store } from '../store.js';
import { apiUrl } from '../../core/api.js';
import { timeoutSignal } from '../../core/signal.js';
import { collection, destinations, fit, journal, legCodes, weekLine } from '../../core/collection.js';
import { placesWords, placeWords } from '../../core/seen-place.js';
import { stats, useStore } from './hooks.js';
import { Button, Eyebrow } from './bits.jsx';
import { MapCredits } from './Sky.jsx';
import { Panel } from './Panel.jsx';

const date = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short' });
const SESSIONS = 6, MORE = 10; // journal sessions shown at first, and added per press

// Airport positions for the route codes, from our own server's /api/places ({ [code]: { name,
// city, lat, lon } }), kept for the life of the page. Codes it does not know are remembered as
// unknown. When the request fails nothing is remembered: the map waits and the next open asks again.
const known = new Map();
function usePlaces(codes) {
  const [version, setVersion] = useState(0);
  const missing = codes.filter((c) => !known.has(c)).slice(0, 500).join(',');
  useEffect(() => {
    if (!missing) return;
    let live = true;
    fetch(apiUrl(`/api/places?codes=${missing}`, import.meta.env.VITE_API_URL), { signal: timeoutSignal(10000) })
      .then((r) => { if (!r.ok) throw new Error(`/api/places returned ${r.status}`); return r.json(); })
      .then((found) => {
        for (const c of missing.split(',')) known.set(c, found?.[c] ?? null);
        if (live) setVersion((v) => v + 1);
      }, (e) => console.warn('airport positions unavailable', e.message));
    return () => { live = false; };
  }, [missing]);
  return useMemo(() => Object.fromEntries([...known].filter(([, p]) => p)), [version]);
}

// The logbook as the reward and the story: counts, a journal of watching sessions, the places
// the planes flew between, the types you have, the latest firsts, rare visitors, and the types
// that pass over you that you have not caught yet.
export function CollectionPanel({ log, wide }) {
  const st = stats.use();
  const codes = useMemo(() => legCodes(log.log), [log.log]);
  const places = usePlaces(codes);
  const c = useMemo(() => collection(log.log, st), [log.log, st]);
  const days = useMemo(() => journal(log.log, { stats: st, places }), [log.log, st, places]);
  const where = useMemo(() => destinations(log.log, places), [log.log, places]);
  const week = weekLine(st);
  // Back from a place on the map: as it was left.
  const scroller = useRef(null), [left] = useState(() => store.get().logbookLeft);
  useLayoutEffect(() => {
    if (left) { scroller.current.scrollTop = left.scroll; store.set({ logbookLeft: null }); }
  }, [left]);
  const showOnMap = (s, view) => {
    const back = store.get().mode;
    store.set({ panel: null, seenAt: { lat: s.place.lat, lon: s.place.lon, when: s.when, back }, logbookLeft: { ...view, scroll: scroller.current.scrollTop } });
    actions.setMode?.('overview');
  };
  return (
    <Panel title="Logbook" wide={wide} scroller={scroller}>
      <div className="flex flex-col gap-4 pt-2">
        <div className="grid grid-cols-3 gap-2.5">
          {[['planes spotted', c.counts.planes], ['aircraft types', c.counts.types], ['airlines', c.counts.airlines]].map(([label, n]) => (
            <div key={label} className="rounded-xl bg-tint p-3">
              <div className="font-heading text-[26px] font-semibold text-amber tabular-nums">{n}</div>
              <div className="text-xs text-soft">{label}</div>
            </div>
          ))}
        </div>
        {log.pending > 0 && <p role="status" className="text-sm text-soft">Waiting to sync {log.pending} {log.pending === 1 ? 'change' : 'changes'} with home.</p>}
        {!c.counts.planes && (
          <p className="text-[15px] leading-relaxed">Nothing here yet. When you see a plane for real, open it and press <span className="font-semibold">Spotted it</span>. Each new type becomes a tile here.</p>
        )}
        {days.length > 0 && <Journal days={days} sightings={c.counts.sightings} left={left} showOnMap={showOnMap} removePlace={log.removePlace} />}
        {where.airports.length > 0 && <Places where={where} />}
        {c.types.length > 0 && <>
          <Eyebrow accent className="mt-2">Types</Eyebrow>
          <ul className="grid grid-cols-2 gap-2.5">{c.types.map((t) => (
            <li key={t.family} className="flex flex-col gap-1 rounded-xl bg-tint p-3">
              <span className="text-[15px] font-semibold text-ink">{t.family}</span>
              <span className="text-xs text-soft">{t.n} spotted · first on {date.format(t.first)}{t.rare ? ' · rare here' : ''}</span>
            </li>
          ))}</ul>
        </>}
        {c.firsts.length > 0 && <>
          <Eyebrow>Latest firsts</Eyebrow>
          <ul className="flex flex-col gap-1.5">{c.firsts.map((t) => (
            <li key={t.family} className="flex items-center gap-2 text-sm"><Star aria-hidden="true" className="size-4 shrink-0 text-amber" />Your first {t.family}, {date.format(t.first)}</li>
          ))}</ul>
        </>}
        {c.rare.length > 0 && <>
          <Eyebrow>Rare visitors you caught</Eyebrow>
          <p className="text-sm">{c.rare.map((t) => t.family).join(', ')}</p>
        </>}
        <Eyebrow>Still to catch near you</Eyebrow>
        {c.toCatch.length
          ? <ul className="flex flex-col gap-1.5">{c.toCatch.map((m) => (
            <li key={m.family} className="flex justify-between gap-3 rounded-xl border border-dashed border-line px-3 py-2.5 text-sm">
              <span className="text-ink">{m.family}</span><span className="text-right text-soft">{m.note}</span>
            </li>
          ))}</ul>
          : <p className="text-sm text-soft">{st ? 'Once some passes are recorded, the types you have not caught yet show up here.' : 'Loading…'}</p>}
        {week && <p className="mt-2 rounded-xl bg-[rgb(255_196_107/0.14)] px-3.5 py-3 text-sm leading-relaxed">{week}</p>}
      </div>
    </Panel>
  );
}

// Watching sessions, newest first: a title and a recap to glance at, the sightings behind a tap.
// left: what was open when a place was shown on the map, { shown, open: [session], row }.
function Journal({ days, sightings, left, showOnMap, removePlace }) {
  const [shown, setShown] = useState(left?.shown ?? SESSIONS), [open, setOpen] = useState(left?.open ?? []), [row, setRow] = useState(left?.row ?? null);
  const station = useStore((s) => s.station);
  const toggled = (key, on) => setOpen((was) => (was.includes(key) === on ? was : on ? [...was, key] : was.filter((k) => k !== key)));
  return (
    <section aria-labelledby="journal-title" className="mt-2 flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <Eyebrow accent><span id="journal-title">Journal</span></Eyebrow>
        <span className="text-xs text-soft">{sightings} sighting{sightings === 1 ? '' : 's'} in {days.length} session{days.length === 1 ? '' : 's'}</span>
      </div>
      <ol className="flex flex-col gap-2.5">{days.slice(0, shown).map((d) => (
        <li key={d.key}>
          <details className="group rounded-xl bg-tint" open={open.includes(d.key)} onToggle={(e) => toggled(d.key, e.currentTarget.open)}>
            <summary className="flex min-h-11 cursor-pointer list-none flex-col gap-1 rounded-xl p-3 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center justify-between gap-3">
                <span className="font-heading text-[17px] font-semibold text-ink">{d.title}</span>
                <span className="flex items-center gap-1.5 text-xs text-soft tabular-nums">
                  {d.when}<ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-180" />
                </span>
              </span>
              <span className="text-[13px] leading-[18px] text-soft">{placesWords(d.sightings.map((s) => s.place), station)}</span>
              <span className="text-sm leading-relaxed text-soft">{d.recap}</span>
            </summary>
            <ol className="border-t border-line px-3 py-1">{d.sightings.map((s) => (
              <Sighting key={s.key} s={s} station={station} open={row === s.key} onToggle={() => setRow(row === s.key ? null : s.key)}
                onMap={() => showOnMap(s, { shown, open, row: s.key })} onRemove={() => removePlace(s.id)} />
            ))}</ol>
          </details>
        </li>
      ))}</ol>
      {days.length > shown && (
        <button type="button" onClick={() => setShown(shown + MORE)} className="min-h-11 self-start rounded-full border border-line px-4 text-sm">
          Show earlier sessions
        </button>
      )}
      <p className="text-[13px] leading-[18px] text-soft">Your server saves sightings from every place. Away locations are rounded to about 100 m.</p>
    </section>
  );
}

// One sighting: who and from where to where, and behind a tap the flight and where you stood.
function Sighting({ s, station, open, onToggle, onMap, onRemove }) {
  const [asking, setAsking] = useState(false);
  const away = s.place?.kind === 'away', where = placeWords(s.place, station), small = 'text-[13px] leading-[18px] text-soft';
  return (
    <li className="border-b border-line text-sm last:border-b-0">
      <button type="button" aria-expanded={open} onClick={onToggle} className="grid min-h-11 w-full grid-cols-[auto_1fr_auto] items-baseline gap-2 py-2.5 text-left">
        <span className="text-soft tabular-nums">{s.when}</span>
        <span className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5 text-ink">
            {s.who}
            {s.first && <Star aria-label={`your first ${s.first}`} className="size-3.5 shrink-0 text-amber" />}
          </span>
          <span className={small}>{[s.route ?? 'Route not on file', s.rare && !s.first ? 'rare here' : null].filter(Boolean).join(' · ')}</span>
          {!open && <span className={small}>{where}</span>}
        </span>
        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 self-center text-soft transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="flex flex-col gap-1 pb-3">
          {s.detail && <p className={small}>{s.detail}</p>}
          <p className={small}>{s.place?.kind === 'home' ? 'Seen at home' : where}</p>
          {away && <p className={small}>Approximate location · rounded to about 100 m</p>}
          {s.placePending && <p role="status" className={small}>Waiting to sync</p>}
          {s.place && !asking && (
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              {away && <Button variant="amber" onClick={onMap}>Show on map</Button>}
              <Button variant="outline" onClick={() => setAsking(true)}>Remove place</Button>
            </div>
          )}
          {s.place && asking && (
            <div role="group" aria-labelledby={`remove-${s.id}`} className="mt-2 flex flex-col gap-1">
              <p id={`remove-${s.id}`} className="text-[15px] text-ink">Remove this place?</p>
              <p className={small}>The sighting will stay in your logbook.</p>
              <div className="mt-1.5 grid grid-cols-2 gap-2.5">
                <Button variant="outline" autoFocus onClick={() => setAsking(false)}>Cancel</Button>
                <Button variant="amber" onClick={() => { setAsking(false); onRemove(); }}>Remove</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

// A sighting's place on the map, and nothing else: no planes, no controls but the way back.
export function SeenOnMap({ at }) {
  const mode = useStore((s) => s.mode), note = useStore((s) => s.mapNote);
  useEffect(() => store.set({ insets: { top: 64, bottom: 24, rest: 24 }, covered: false }), []);
  const back = () => {
    store.set({ seenAt: null, panel: 'collection' });
    if (at.back === 'home') actions.setMode?.('home');
  };
  // The scene started again and is back in the sky.
  useEffect(() => { if (mode !== 'overview') back(); }, [mode]);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') back(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <div className="safe-top absolute top-3 left-3 md:top-6 md:left-6">
        <Button autoFocus className="shadow-lg" onClick={back}><ArrowLeft aria-hidden="true" className="size-4" />Back to Logbook</Button>
      </div>
      <p className="sr-only" role="status">Seen here, {at.when}. The circle is about 100 m around.</p>
      {note && <p className="glass absolute bottom-10 left-1/2 -translate-x-1/2 rounded-full px-4 py-2 text-sm text-soft">The streets did not load.</p>}
      <MapCredits className="absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap" />
    </>
  );
}

// Where they were going: the map of placed airports and legs, then the same in words.
function Places({ where }) {
  const top = where.airports.slice(0, 6);
  const both = (a) => [a.to && `${a.to} heading there`, a.from && `${a.from} from there`].filter(Boolean).join(', ');
  return (
    <section aria-labelledby="places-title" className="mt-2 flex flex-col gap-2.5">
      <Eyebrow accent><span id="places-title">Where they were going</span></Eyebrow>
      {where.placed.length > 0
        ? <RouteMap where={where} />
        : <p className="text-sm text-soft">The map fills in once the server knows where these airports are.</p>}
      <ul className="flex flex-col gap-1.5">{top.map((a) => (
        <li key={a.code} className="flex justify-between gap-3 text-sm">
          <span className="text-ink">{a.label} <span className="text-xs text-soft">{a.code}</span></span>
          <span className="text-right text-soft">{both(a)}</span>
        </li>
      ))}</ul>
      {where.placed.length > 0 && where.unknown.length > 0 && (
        <p className="text-xs text-soft">Not on the map yet: {where.unknown.map((a) => a.code).join(', ')}.</p>
      )}
      {where.noRoute > 0 && (
        <p className="text-xs text-soft">{where.noRoute === 1 ? 'One sighting has' : `${where.noRoute} sightings have`} no route on file.</p>
      )}
    </section>
  );
}

// Airports as points of light and the legs between them as faint arcs, like a sky chart. No
// coastlines: nothing is fetched for it. Each arc bows to its left, so there and back stay apart.
const W = 340, H = 220, LABELS = 6;
function RouteMap({ where }) {
  const at = fit(where.placed.map((a) => a.place), W, H);
  const xy = new Map(where.placed.map((a) => [a.code, at(a.place.lat, a.place.lon)]));
  const most = where.placed[0].n, busiest = where.legs[0]?.n ?? 1;
  const name = where.placed.slice(0, 3).map((a) => a.label).join(', ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" className="w-full rounded-xl bg-tint"
      aria-label={`Map of ${where.placed.length} airport${where.placed.length === 1 ? '' : 's'} your planes flew between, most often ${name}`}>
      {where.legs.map((l) => {
        const [x1, y1] = xy.get(l.from), [x2, y2] = xy.get(l.to);
        const qx = (x1 + x2) / 2 + (y2 - y1) * 0.18, qy = (y1 + y2) / 2 - (x2 - x1) * 0.18;
        return <path key={l.key} d={`M${x1} ${y1}Q${qx} ${qy} ${x2} ${y2}`} fill="none" className="stroke-amber"
          strokeOpacity={0.25 + 0.45 * (l.n / busiest)} strokeWidth={1 + Math.min(l.n, 5) * 0.3} strokeLinecap="round" />;
      })}
      {where.placed.map((a, i) => {
        const [x, y] = xy.get(a.code), r = 2 + 3 * Math.sqrt(a.n / most), left = x > W - 60;
        return (
          <g key={a.code}>
            <circle cx={x} cy={y} r={r} className={i < LABELS ? 'fill-amber' : 'fill-soft'} fillOpacity={i < LABELS ? 1 : 0.7} />
            {/* ponytail: only the busiest few are labelled and labels may overlap, add collision checks if it gets crowded */}
            {i < LABELS && <text x={left ? x - r - 4 : x + r + 4} y={y + 3.5} textAnchor={left ? 'end' : 'start'} className="fill-soft text-[10px]">{a.code}</text>}
          </g>
        );
      })}
    </svg>
  );
}
