import { useMemo } from 'react';
import { Star } from 'lucide-react';
import { collection, weekLine } from '../collection.js';
import { stats } from './hooks.js';
import { Eyebrow } from './bits.jsx';
import { Panel } from './Panel.jsx';

const date = new Intl.DateTimeFormat([], { day: 'numeric', month: 'short' });

// The logbook as the reward: counts, the types you have, the latest firsts, rare visitors, and
// the types that pass over you that you have not caught yet.
export function CollectionPanel({ log, wide }) {
  const st = stats.use();
  const c = useMemo(() => collection(log.log, st), [log.log, st]);
  const week = weekLine(st);
  return (
    <Panel title="Collection" wide={wide}>
      <div className="flex flex-col gap-4 pt-2">
        <div className="grid grid-cols-3 gap-2.5">
          {[['planes spotted', c.counts.planes], ['aircraft types', c.counts.types], ['airlines', c.counts.airlines]].map(([label, n]) => (
            <div key={label} className="rounded-xl bg-tint p-3">
              <div className="font-heading text-[26px] font-semibold text-amber tabular-nums">{n}</div>
              <div className="text-xs text-soft">{label}</div>
            </div>
          ))}
        </div>
        {!c.counts.planes && (
          <p className="text-[15px] leading-relaxed">Nothing here yet. When you see a plane for real, open it and press <span className="font-semibold">Spotted it</span>. Each new type becomes a tile here.</p>
        )}
        {c.types.length > 0 && <>
          <Eyebrow accent>Types</Eyebrow>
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
