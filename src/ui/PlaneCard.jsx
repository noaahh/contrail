import { useState } from 'react';
import { Check, Compass, Crosshair, History, Navigation, Star, X } from 'lucide-react';
import { homeAlert } from '../home-alert.js';
import { actions, store } from '../store.js';
import { dataLine, planeSentence } from '../../core/words.js';
import { typeNames } from '../../core/names.js';
import { useProfile, useStore, useWhereabouts } from './hooks.js';
import { Button, Eyebrow, cx } from './bits.jsx';

const dayMonth = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short', year: 'numeric' });
const clock = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
const day = (t) => (new Date(t).getFullYear() === new Date().getFullYear() ? dayMonth : dayMonthYear).format(t);
const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

// One plane: who it is, where it flies from and to, one sentence about where it is and where it
// will pass, and what you and it have behind you. The numbers sit behind "More".
export function PlaneCard({ log, className }) {
  const f = useStore((s) => s.selected), following = useStore((s) => s.followingHex && s.followingHex === s.selectedHex);
  const [more, setMore] = useState(false), preview = useStore((s) => s.alert?.state === 'preview');
  useWhereabouts();
  const profile = useProfile(f?.hex);
  if (!f) return null;
  const spotted = log.spotted(f);
  const earlier = log.log.filter((e) => e.hex === f.hex && e.id !== spotted?.id);
  const family = typeNames(f.type, f.aircraft)?.family;
  const firstOfType = !spotted && family && !log.log.some((e) => typeNames(e.type, e.aircraft)?.family === family);
  const r = f.route && f.route !== 'error' ? f.route : null;
  const sub = [!r && f.route === undefined && 'Looking up the route', f.callsign !== f.name && f.callsign, f.registration].filter(Boolean).join(' · ');
  return (
    <article aria-label={f.name} className={cx('flex flex-col', className)}>
      {f.photo
        ? <img src={f.photo} alt={`Photo of ${f.registration ?? f.name}`} className="aspect-[2/1] w-full rounded-t-2xl object-cover" />
        : f.metaStatus === 'pending' && <div aria-hidden="true" className="aspect-[2/1] w-full animate-pulse rounded-t-2xl bg-tint" />}
      <div className="flex flex-col gap-3.5 px-5 pt-[18px] pb-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-2xl leading-tight font-semibold text-ink">{f.name}</h2>
            {sub && <p className="mt-1 truncate text-sm text-soft">{sub}</p>}
          </div>
          <button type="button" aria-label="Close" onClick={() => actions.deselect?.()}
            className="-mt-1 -mr-2 grid size-11 shrink-0 place-items-center rounded-xl text-ink hover:bg-tint"><X className="size-5" /></button>
        </header>
        {r && <Journey r={r} />}
        <p className="text-base leading-relaxed text-ink">{planeSentence(f)}</p>
        <div className="flex gap-2">
          <Button variant={following ? 'outline' : 'amber'} className="flex-1" aria-pressed={!!following}
            onClick={() => (following ? actions.unfollow?.() : actions.follow?.(f.hex))}>
            <Crosshair aria-hidden="true" className="size-4" />{following ? 'Following' : 'Follow it'}
          </Button>
          <Button variant="outline" className={cx('flex-1', spotted && 'border-amber text-amber')} aria-pressed={!!spotted} onClick={() => log.toggle(f)}>
            <Check aria-hidden="true" className="size-4" />{spotted ? `Spotted at ${clock.format(spotted.at)}` : earlier.length ? 'Spotted it again' : 'Spotted it'}
          </Button>
        </div>
        {preview
          ? <Button variant="plain" className="-mt-1.5 justify-start px-2 text-soft" onClick={homeAlert.checkHere}><Navigation aria-hidden="true" className="size-4" />Use my location</Button>
          : <Button variant="plain" className="-mt-1.5 justify-start px-2 text-soft" onClick={() => store.set({ panel: 'outside' })}>
            <Compass aria-hidden="true" className="size-4" />Find this plane
          </Button>}
        {firstOfType && (
          <p className="flex items-center gap-2 text-sm text-amber"><Star aria-hidden="true" className="size-4" />First {typeNames(f.type, f.aircraft).short} in your collection</p>
        )}
        <YouAndIt earlier={earlier} visits={profile?.visits} />
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)}
          className="flex min-h-11 items-center justify-between gap-3 border-t border-line pt-3 text-left text-[13px] text-soft">
          <span className="min-w-0 truncate">Flight data: {dataLine(f)}</span><span className="shrink-0 text-ink">{more ? 'Less' : 'More'}</span>
        </button>
        {more && <FlightData f={f} />}
      </div>
    </article>
  );
}

// City to city, with a mark for how far along it is.
function Journey({ r }) {
  const p = r.progress == null ? null : Math.min(1, Math.max(0, r.progress));
  const from = r.origin.city ?? r.origin.code, to = r.destination.city ?? r.destination.code;
  return (
    <div>
      <p className="sr-only">{`From ${from} to ${to}${p == null ? '' : `, ${Math.round(p * 100)}% of the way`}.`}</p>
      <div aria-hidden="true">
        <div className="flex items-center gap-3 font-heading text-xl font-semibold text-ink">
          <span>{r.origin.code}</span>
          <span className="relative h-px flex-1 bg-line">
            {p != null && <>
              <span className="absolute inset-y-0 left-0 bg-amber" style={{ width: `${p * 100}%` }} />
              <span className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber" style={{ left: `${p * 100}%` }} />
            </>}
          </span>
          <span>{r.destination.code}</span>
        </div>
        <div className="mt-0.5 flex justify-between gap-3 text-sm text-soft">
          <span className="min-w-0 truncate">{r.origin.city}</span>
          <span className="min-w-0 truncate text-right">{r.destination.city}</span>
        </div>
      </div>
    </div>
  );
}

const legOf = (e) => (e.originCity && e.destinationCity ? `${e.originCity} to ${e.destinationCity}`
  : e.origin && e.destination ? `${e.origin} to ${e.destination}` : e.leg?.replace(' → ', ' to ') ?? e.callsign);

// Your history with this aircraft: the times you spotted it, and apart from those, how often
// it passed over home, from the server's record. Only what is on file.
function YouAndIt({ earlier, visits }) {
  if (!earlier.length && !visits) return null;
  const shown = earlier.slice(0, 3);
  return (
    <section aria-label="You and this plane" className="flex flex-col gap-2 border-t border-line pt-3">
      <Eyebrow>You and this plane</Eyebrow>
      {earlier.length > 0 && (
        <div className="text-sm text-ink">
          <p className="flex items-center gap-2"><Check aria-hidden="true" className="size-4 shrink-0 text-amber" />You spotted it {times(earlier.length)} before</p>
          <ul className="mt-1 flex flex-col gap-0.5 pl-6 text-soft">
            {shown.map((e) => <li key={e.id}><span className="tabular-nums">{day(e.at)}</span>{legOf(e) && `, ${legOf(e)}`}</li>)}
            {earlier.length > shown.length && <li>and {earlier.length - shown.length} more in your log</li>}
          </ul>
        </div>
      )}
      {visits && (
        <p className="flex items-center gap-2 text-sm text-soft">
          <History aria-hidden="true" className="size-4 shrink-0" />
          {visits.count === 0 ? 'No earlier passes over home on record'
            : visits.count === 1 ? `Passed over home once before, on ${day(visits.last)}`
            : `Passed over home ${times(visits.count)} since ${day(visits.first)}, last on ${day(visits.last)}`}
        </p>
      )}
    </section>
  );
}

function FlightData({ f }) {
  const r = f.route && f.route !== 'error' ? f.route : null;
  const rows = [
    ['Altitude', f.level], ['Speed', f.gs != null && `${Math.round(f.gs)} kt`],
    ['Vertical', f.vs ? `${f.vs > 0 ? 'climbing' : 'descending'} ${Math.abs(Math.round(f.vs / 100) * 100)} fpm` : 'level'],
    ['Track', f.track != null && `${Math.round(f.track)}°`],
    ['Seen from you', `${Math.round(f.now.bearing)}°, ${Math.round(f.now.elevation)}° up, ${(f.now.dist / 1000).toFixed(1)} km`],
    ['Route', r && `${r.origin.code} to ${r.destination.code}${r.progress != null ? `, ${Math.round(r.progress * 100)}% flown` : ''}`],
    ['Aircraft', [f.aircraft, f.type].filter(Boolean).join(', ')], ['Registration', f.registration], ['Callsign', f.callsign],
    ['Squawk', f.squawk], ['Transponder', f.hex.toUpperCase()], ['Heard by', f.own ? 'your receiver' : f.source],
  ].filter(([, v]) => v);
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => [<dt key={k} className="text-soft">{k}</dt>, <dd key={`${k}v`} className="text-ink tabular-nums">{v}</dd>])}
    </dl>
  );
}
