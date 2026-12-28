import { X } from 'lucide-react';
import { openArchive } from '../area.js';
import { hideFlown, showFlown } from '../flown.js';
import { FLOWN_COLORS } from '../flown-layer.js';
import { BANDS, SPANS, TRACKS_MAX } from '../../core/tracks.js';
import { hhmm, shortDate } from '../../core/time.js';
import { number } from '../../core/words.js';
import { Choice, Pick } from '../station/parts.jsx';
import { useStore } from './hooks.js';
import { Button } from './bits.jsx';

// Beside the map while it shows where planes have been: which ones, and what the colours say.
export function FlownPanel() {
  const f = useStore((s) => s.flown), info = useStore((s) => s.flownInfo), dark = useStore((s) => ['dusk', 'night'].includes(s.sun?.phase ?? 'night'));
  if (!f || !info) return null;
  const back = () => { hideFlown(); openArchive(); };
  return (
    <section aria-label="Flown" className="glass flex flex-col gap-3 rounded-2xl px-4 pt-3 pb-4">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-ink">{f.one ? `${f.one.who}, ${shortDate(f.one.at)}, ${hhmm(f.one.at)}` : 'Where planes have been'}</h2>
        <button type="button" aria-label="Close" onClick={hideFlown} className="-my-1 -mr-2 grid size-10 shrink-0 place-items-center rounded-xl text-ink hover:bg-tint"><X className="size-5" /></button>
      </header>
      {!f.one && (
        <div className="flex flex-wrap items-center gap-2">
          <Choice label="How far back" options={SPANS} value={f.span} onChange={(span) => showFlown({ ...f, span })} />
          {(info.sources.length > 1 || f.src) && <Pick label="From" value={f.src} onChange={(src) => showFlown({ ...f, src })} options={[{ key: '', name: 'every source' }, ...info.sources.map((s) => ({ key: s.id, name: s.id }))]} />}
        </div>
      )}
      <p role="status" className="text-[13px] leading-relaxed text-soft tabular-nums">{words(f, info)}</p>
      <ul aria-label="Height above sea" className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] text-soft">
        {BANDS.map((b, i) => <li key={b.name} className="flex items-center gap-2"><span aria-hidden="true" className="h-1 w-5 rounded-full" style={{ background: FLOWN_COLORS[dark ? 'dark' : 'light'][i], boxShadow: dark ? undefined : '0 0 0 1px rgb(255 255 255 / 0.7)' }} />{b.name}</li>)}
      </ul>
      {f.one && <Button variant="outline" onClick={back}>Back to the archive</Button>}
    </section>
  );
}

function words(f, { state, count, more }) {
  if (state === 'loading') return 'Asking the server…';
  if (state === 'failed') return 'The server is not answering. Asking again.';
  if (f.one) return count ? 'Its way as far as it was recorded. Point at it for the time and height.' : 'Its way was not recorded.';
  if (!count) return 'Nothing recorded in this time.';
  return `${more ? `The latest ${number.format(TRACKS_MAX)} flights. There were more.` : `${number.format(count)} flight${count === 1 ? '' : 's'}, counted once for each source.`} Point at a line for who it was.`;
}
