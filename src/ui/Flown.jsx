import { X } from 'lucide-react';
import { openArchive } from '../area.js';
import { hideFlown, isHeat, showFlown } from '../flown.js';
import { FLOWN_COLORS } from '../flown-layer.js';
import { hideHeard, showHeard } from '../heard.js';
import { HEARD_COLORS, SHARE_COLORS } from '../heat-layer.js';
import { DAYS, MEASURES } from '../../core/reception.js';
import { BANDS, SPANS, TRACKS_MAX } from '../../core/tracks.js';
import { hhmm, shortDate } from '../../core/time.js';
import { compass, number } from '../../core/words.js';
import { Choice, Pick } from '../station/parts.jsx';
import { useStore } from './hooks.js';
import { Button } from './bits.jsx';

const FLOWN_SPANS = [...SPANS, ...DAYS.slice(1)]; // lines, then heatmaps
const useDark = () => useStore((s) => ['dusk', 'night'].includes(s.sun?.phase ?? 'night'));
const sinceDay = (day) => shortDate(new Date(`${day}T00:00`));

const Card = ({ name, title, onClose, children }) => (
  <section aria-label={name} className="glass flex flex-col gap-3 rounded-2xl px-4 pt-3 pb-4">
    <header className="flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
      <button type="button" aria-label="Close" onClick={onClose} className="-my-1 -mr-2 grid size-10 shrink-0 place-items-center rounded-xl text-ink hover:bg-tint"><X className="size-5" /></button>
    </header>
    {children}
  </section>
);
const Scale = ({ colors, from, to }) => (
  <p className="flex items-center gap-2 text-[13px] text-soft">{from}<span aria-hidden="true" className="h-2.5 flex-1 rounded-full" style={{ background: `linear-gradient(90deg, ${colors.join(', ')})` }} />{to}</p>
);
const says = (state) => (state === 'loading' ? 'Asking the server…' : state === 'failed' ? 'The server is not answering. Asking again.' : null);

// Beside the map while it shows where planes have been: which ones, and what the colours say.
export function FlownPanel() {
  const f = useStore((s) => s.flown), info = useStore((s) => s.flownInfo), dark = useDark();
  if (!f || !info) return null;
  const heat = isHeat(f), colors = FLOWN_COLORS[dark ? 'dark' : 'light'];
  const back = () => { hideFlown(); openArchive(); };
  return (
    <Card name="Flown" title={f.one ? `${f.one.who}, ${shortDate(f.one.at)}, ${hhmm(f.one.at)}` : 'Where planes have been'} onClose={hideFlown}>
      {!f.one && (
        <div className="flex flex-wrap items-center gap-2">
          <Choice label="How far back" options={FLOWN_SPANS} value={f.span} onChange={(span) => showFlown({ ...f, span })} />
          {(info.sources.length > 1 || f.src) && <Pick label="From" value={f.src} onChange={(src) => showFlown({ ...f, src })} options={[{ key: '', name: 'every source' }, ...info.sources.map((s) => ({ key: s.id, name: s.id }))]} />}
          {heat && <Pick label="Height" value={f.band ?? ''} onChange={(v) => showFlown({ ...f, band: v === '' ? null : +v })} options={[{ key: '', name: 'any' }, ...BANDS.map((b, i) => ({ key: i, name: b.name }))]} />}
        </div>
      )}
      <p role="status" className="text-[13px] leading-relaxed text-soft tabular-nums">{words(f, info)}</p>
      {heat ? <Scale colors={[...colors].reverse()} from="Few flights" to="Many" /> : <ul aria-label="Height above sea" className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] text-soft">
        {BANDS.map((b, i) => <li key={b.name} className="flex items-center gap-2"><span aria-hidden="true" className="h-1 w-5 rounded-full" style={{ background: colors[i], boxShadow: dark ? undefined : '0 0 0 1px rgb(255 255 255 / 0.7)' }} />{b.name}</li>)}
      </ul>}
      {f.one && <Button variant="outline" onClick={back}>Back to the archive</Button>}
    </Card>
  );
}

function words(f, { state, count, more, since }) {
  if (says(state)) return says(state);
  if (f.one) return count ? 'Its way as far as it was recorded. Point at it for the time and height.' : 'Its way was not recorded.';
  if (!count) return 'Nothing recorded in this time.';
  if (isHeat(f)) return `${f.src ? '' : 'Each flight counts once, whichever source had it. '}Recorded since ${sinceDay(since)}. Point at a place for the number.`;
  return `${more ? `The latest ${number.format(TRACKS_MAX)} flights. There were more.` : `${number.format(count)} flight${count === 1 ? '' : 's'}, counted once for each source.`} Point at a line for who it was.`;
}

// The same for what your antenna hears.
export function HeardPanel() {
  const h = useStore((s) => s.heard), info = useStore((s) => s.heardInfo), dark = useDark();
  if (!h || !info) return null;
  const share = h.measure === 'share';
  return (
    <Card name="Heard" title="What your antenna hears" onClose={hideHeard}>
      <div className="flex flex-wrap items-center gap-2">
        <Choice label="What to show" options={MEASURES} value={h.measure} onChange={(measure) => showHeard({ measure })} />
        <Choice label="How far back" options={DAYS} value={h.days} onChange={(days) => showHeard({ days })} />
        {info.sources.length > 1 && <Pick label="Receiver" value={info.src} onChange={(src) => showHeard({ src })} options={info.sources.map((id) => ({ key: id, name: id }))} />}
      </div>
      <p role="status" className="text-[13px] leading-relaxed text-soft tabular-nums">{heardWords(share, info)}</p>
      <Scale colors={(share ? SHARE_COLORS : HEARD_COLORS)[dark ? 'dark' : 'light']} from={share ? '0%' : 'Seldom'} to={share ? '100%' : 'Often'} />
    </Card>
  );
}

function heardWords(share, { state, count, known, since, horizon, far }) {
  if (says(state)) return says(state);
  if (!count) return horizon === 'loading' ? 'The hills are still being worked out. Counting starts once they are.' : 'Nothing counted in this time.';
  if (share && !known) return 'No other source had a plane in this time, so there is nothing to compare with. Times heard still says where you hear them.';
  return `${share ? 'Of the planes another source had there, how many you heard too.' : 'How often a plane you heard was there.'} ${far ? `The farthest was about ${Math.round(far.dist / 1000)} km away in the ${compass(far.bearing)}. ` : ''}Counted since ${sinceDay(since)}.`;
}

// Which one of the layers is on the map: your horizon's lines unless another one is asked for.
export function LayerChoice() {
  const on = useStore((s) => (s.heard ? 'heard' : s.flown ? 'flown' : 'sight')), receiver = useStore((s) => !!s.status?.receiver);
  const pick = (key) => { if (key === 'heard') showHeard(); else if (key === 'flown') showFlown(); else { hideHeard(); hideFlown(); } };
  return (
    <div className="glass flex items-center rounded-xl px-1">
      <Choice label="On the map" value={on} onChange={pick} options={[{ key: 'sight', name: 'In sight' }, ...(receiver || on === 'heard' ? [{ key: 'heard', name: 'Heard' }] : []), { key: 'flown', name: 'Flown' }]} />
    </div>
  );
}
