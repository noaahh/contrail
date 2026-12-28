import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { passStory } from '../../core/tonight.js';
import { Button, Eyebrow } from './bits.jsx';

// One recorded pass, told from what the server kept when it happened. It stays as it was whether
// the aircraft has gone or come back: only a button offers the live one when it is in the sky.
// row: a timeline().passed row; log: logbook entries; live: it is in the sky now; onShow: show it;
// onWay: optional, show the way it took. conditions(pass): optional, the conditions at the time of the pass.
export function PassSnapshot({ row, log, live, onShow, onWay, onClose, conditions, now }) {
  const heading = useRef(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('article')?.scrollIntoView({ block: 'center' });
  }, [row.key]);
  const s = passStory(row.pass, log, now, row.sighting);
  return (
    <article aria-labelledby="pass-title" className="flex flex-col gap-3 rounded-2xl bg-tint px-4 py-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Eyebrow accent={s.sighted}>{s.sighted ? 'You saw this one' : 'Recorded'} · {s.when}</Eyebrow>
          <h2 id="pass-title" ref={heading} tabIndex={-1} className="mt-1 font-heading text-xl leading-tight font-semibold text-ink outline-none">{row.who}</h2>
          {row.route && <p className="mt-0.5 text-sm text-soft">{row.route}</p>}
        </div>
        <button type="button" aria-label="Close this pass" onClick={onClose}
          className="-mt-1 -mr-2 grid size-11 shrink-0 place-items-center rounded-xl text-ink hover:bg-tint"><X aria-hidden="true" className="size-5" /></button>
      </header>
      <p className="text-[15px] leading-relaxed text-ink">{s.closest}</p>
      <p className="text-sm leading-relaxed text-soft">{s.seen} {s.heard}</p>
      {s.facts.length > 0 && <p className="text-[13px] text-soft">{s.facts.join(' · ')}</p>}
      {conditions && <div data-slot="conditions">{conditions(row.pass)}</div>}
      {onWay && <Button variant="outline" onClick={onWay}>Show its way on the map</Button>}
      {live && <Button variant="outline" onClick={onShow}>It is in your sky again. Show it</Button>}
    </article>
  );
}
