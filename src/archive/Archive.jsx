import { useCallback, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download, X } from 'lucide-react';
import { readHistory } from '../api.js';
import { actions, store } from '../store.js';
import { openSky } from '../area.js';
import { showFlown } from '../flown.js';
import { ARCHIVE_MAX, countBy, GROUPINGS, overTime, pick, REACH, reachStart, sortPasses, spanWords, toCsv } from '../../core/archive.js';
import { typeNames } from '../../core/names.js';
import { dayOf, hhmm, midnight, shortDate, WEEK } from '../../core/time.js';
import { timeline } from '../../core/tonight.js';
import { compass, km, number } from '../../core/words.js';
import { stats, useLog, useSkyFirst, useStore, useWidth } from '../ui/hooks.js';
import { cx } from '../ui/bits.jsx';
import { Page } from '../ui/Page.jsx';
import { PassSnapshot } from '../ui/PassSnapshot.jsx';
import { Asking, Choice, Heading, Nothing, usePoll } from '../station/parts.jsx';

const ROWS = 200; // shown at first, and added with each press
const day = (t) => shortDate(t);

// Every pass the server recorded over home: when, what, from where. Not the logbook, which is what you saw.
export default function Archive() {
  const [days, setDays] = useState(7), [by, setBy] = useState('type'), [filter, setFilter] = useState({ only: {}, span: null, words: '' }), [open, setOpen] = useState(null);
  const log = useLog(), st = stats.use();
  const load = useCallback(() => { const now = Date.now(); return readHistory(ARCHIVE_MAX, reachStart(days, now)).then((r) => ({ ...r, days, now })); }, [days]);
  const { data, error } = usePoll(load, 60000), passes = data?.passes;
  const shown = useMemo(() => passes && pick(passes, filter), [passes, filter]);
  const set = (more) => { setFilter((f) => ({ ...f, ...more })); setOpen(null); };
  const only = (key, group) => { const { [key]: was, ...rest } = filter.only; set({ only: was === group ? rest : { ...rest, [key]: group } }); };
  const chips = [...(filter.span ? [['span', spanWords(filter.span, day), () => set({ span: null })]] : []), ...Object.entries(filter.only).map(([k, v]) => [k, v, () => only(k, v)])];
  const reach = (d) => { setDays(d); set({ span: null }); };
  const row = open && timeline({ history: [open], log: log.log, stats: st }).passed[0];
  return (
    <Page beside={<p className="text-sm text-soft">Every pass over home the server recorded, whether or not you looked up.</p>}>
      {!data ? <Asking error={error} /> : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6">
          <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-2">
            <Choice label="How far back" options={REACH} value={days} onChange={reach} />
            <input type="search" aria-label="Find a pass" placeholder="Callsign, registration, type" value={filter.words} onChange={(e) => set({ words: e.target.value })}
              className="min-h-9 w-56 rounded-lg border border-line bg-transparent px-3 text-[13px] text-ink placeholder:text-soft" />
            {chips.map(([k, label, off]) => <button key={k} type="button" aria-label={`Remove ${label}`} onClick={off} className="flex min-h-9 items-center gap-1.5 rounded-lg bg-tint px-3 text-[13px] text-amber hover:text-ink">{label}<X aria-hidden="true" className="size-3.5" /></button>)}
            <Export passes={shown} />
          </div>
          {!passes.length ? <Nothing title="Nothing recorded in this time">Contrail records a pass whenever a plane comes close to home while the server runs.</Nothing> : <>
            <When passes={pick(passes, filter, 'span')} from={days ? reachStart(days, data.now) : passes.at(-1).at} to={data.now} span={filter.span} setSpan={(span) => set({ span })} />
            {passes.length >= ARCHIVE_MAX && <p className="text-[13px] text-amber">These are the latest {number.format(ARCHIVE_MAX)} passes. Older ones are not shown.</p>}
            <div className="grid min-h-0 flex-1 grid-cols-[320px_minmax(0,1fr)] gap-6 max-[1199px]:grid-cols-[250px_minmax(0,1fr)]">
              {row ? <div className="min-h-0 overflow-y-auto"><Snapshot row={row} log={log} onClose={() => setOpen(null)} now={data.now} /></div>
                : <Groups rows={countBy(pick(passes, filter, by), by)} by={by} setBy={setBy} on={filter.only[by]} only={(g) => only(by, g)} />}
              <List key={JSON.stringify([days, filter])} passes={shown} open={open} setOpen={setOpen} now={data.now} />
            </div>
          </>}
        </div>
      )}
    </Page>
  );
}

function Snapshot({ row, log, onClose, now }) {
  const live = useStore((s) => s.sky.some((p) => p.hex === row.hex));
  const { hex, at, firstAt, lastAt, src } = row.pass, sky = useSkyFirst();
  const way = () => { actions.deselect?.(); showFlown({ one: { hex, at, firstAt, lastAt, src, who: row.who } }); openSky(); actions.setMode?.('overview'); store.set({ panel: null }); };
  return <PassSnapshot row={row} onWay={sky ? undefined : way} log={log.log} now={now} live={live} onClose={onClose} onShow={() => { openSky(); actions.setMode?.('overview'); actions.select?.(row.hex, { look: true }); store.set({ panel: null }); }} />;
}

function Export({ passes }) {
  const save = (type, text) => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: `${store.get().simulated ? 'simulated-' : ''}passes-${dayOf(Date.now())}.${type === 'text/csv' ? 'csv' : 'json'}` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const Save = ({ name, onClick }) => <button type="button" disabled={!passes.length} onClick={onClick} className="flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-soft hover:bg-tint hover:text-ink disabled:opacity-50"><Download aria-hidden="true" className="size-3.5" />{name}</button>;
  return (
    <div className="ml-auto flex items-center">
      <p role="status" className="mr-2 text-[13px] text-soft tabular-nums">{number.format(passes.length)} pass{passes.length === 1 ? '' : 'es'}</p>
      <Save name="CSV" onClick={() => save('text/csv', toCsv(passes))} /><Save name="JSON" onClick={() => save('application/json', JSON.stringify(passes, null, 1))} />
    </div>
  );
}

// Passes over time. Drag across it to look at a part, click one bar for just that.
const H = 96, L = 34;
function When({ passes, from, to, span, setSpan }) {
  const [ref, width] = useWidth(), [at, setAt] = useState(null), [start, setStart] = useState(null);
  const bars = useMemo(() => overTime(passes, from, to), [passes, from, to]), daily = bars[0]?.to - bars[0]?.from > 2 * 3600000;
  const W = Math.max(0, width - L), w = W / bars.length, max = Math.max(1, ...bars.map((b) => b.n)), x = (i) => L + i * w;
  const index = (e) => Math.min(bars.length - 1, Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / w)));
  const drag = start != null && at != null ? { from: bars[Math.min(start, at)].from, to: bars[Math.max(start, at)].to } : null, chosen = drag ?? span;
  const up = () => { if (drag) setSpan(span && span.from === drag.from && span.to === drag.to ? null : drag); setStart(null); };
  const every = Math.max(1, Math.ceil(bars.length / (W / 90))), marks = bars.map((b, i) => [b, i]).filter(([b]) => daily || midnight(b.from) === b.from || bars.length <= 26);
  const hint = at != null && bars[at] ? `${daily ? `${WEEK[new Date(bars[at].from).getDay()]}, ${day(bars[at].from)}` : `${day(bars[at].from)}, ${hhmm(bars[at].from)}`}: ${bars[at].n}` : 'Drag across to look at a part of it.';
  return (
    <figure ref={ref}>
      <figcaption className="mb-1"><Heading note={hint}>{daily ? 'Passes a day' : 'Passes an hour'}</Heading></figcaption>
      {width > 0 && (
        <svg width={width} height={H + 20} className="block touch-none select-none" role="img" aria-label={`${daily ? 'Passes a day' : 'Passes an hour'}, at most ${max}. The table by hour and the list below say the same.`}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setAt(index(e)); setStart(index(e)); }} onPointerMove={(e) => setAt(index(e))} onPointerUp={up} onPointerCancel={() => setStart(null)} onPointerLeave={() => start == null && setAt(null)}>
          {[0, max].map((v) => <g key={v}><line x1={L} x2={width} y1={H - (v / max) * (H - 8)} y2={H - (v / max) * (H - 8)} stroke="var(--line)" strokeOpacity={v ? 0.4 : 1} /><text x={L - 6} y={H - (v / max) * (H - 8)} dy="0.35em" textAnchor="end" fontSize="11" fill="var(--soft)">{v}</text></g>)}
          {at != null && <rect x={x(at)} width={w} height={H} fill="var(--tint)" />}
          {bars.map((b, i) => b.n > 0 && <rect key={b.from} x={x(i) + (w > 4 ? 1 : 0)} width={Math.max(1, w > 4 ? w - 2 : w)} y={H - (b.n / max) * (H - 8)} height={(b.n / max) * (H - 8)} rx={w > 8 ? 2 : 0} fill={!chosen || (b.from >= chosen.from && b.to <= chosen.to) ? 'var(--theirs)' : 'rgb(255 255 255 / 0.18)'} />)}
          {marks.filter((_, k) => k % (marks.length === bars.length ? every : Math.max(1, Math.ceil(marks.length / (W / 90)))) === 0).map(([b, i]) => <text key={b.from} x={x(i)} y={H + 15} fontSize="11" fill="var(--soft)">{daily || midnight(b.from) === b.from ? day(b.from) : hhmm(b.from)}</text>)}
        </svg>
      )}
    </figure>
  );
}

function Groups({ rows, by, setBy, on, only }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <section aria-label="Counted" className="flex min-h-0 flex-col">
      <div role="group" aria-label="Count by" className="flex flex-wrap pb-2">
        {GROUPINGS.map((g) => <button key={g.key} type="button" aria-pressed={by === g.key} onClick={() => setBy(g.key)} className="min-h-8 rounded-md px-1.5 text-[13px] text-soft hover:text-ink aria-pressed:bg-tint aria-pressed:text-ink">{g.name}</button>)}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {rows.slice(0, 100).map((r) => (
          <li key={r.group}>
            <button type="button" aria-pressed={on === r.group} onClick={() => only(r.group)} disabled={!r.n && on !== r.group}
              className={cx('relative flex min-h-[30px] w-full items-center justify-between gap-3 rounded-md px-2 text-left text-[13px] hover:bg-tint disabled:hover:bg-transparent', on && on !== r.group && 'opacity-50')}>
              <span aria-hidden="true" className={cx('absolute inset-y-1 left-0 rounded-r', on === r.group ? 'bg-[rgb(255_196_107/0.3)]' : 'bg-[rgb(79_143_230/0.28)]')} style={{ width: `${(r.n / max) * 100}%` }} />
              <span className="relative truncate">{r.group}</span><span className="relative tabular-nums text-soft">{number.format(r.n)}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > 100 && <p className="pt-1 text-[13px] text-soft">and {number.format(rows.length - 100)} more with fewer</p>}
    </section>
  );
}

const COLS = [['at', 'Closest'], ['callsign', 'Flight'], ['type', 'Aircraft'], ['route', 'Route'], ['dist', 'Distance', 1], ['side', 'Direction', 1], ['up', 'Highest', 1], ['alt', 'Altitude', 1]];
function List({ passes, open, setOpen, now }) {
  const [sort, setSort] = useState({ key: 'at', down: true }), [n, setN] = useState(ROWS);
  const rows = useMemo(() => sortPasses(passes, sort), [passes, sort]);
  return (
    <div className="min-h-0 overflow-auto rounded-xl border border-line">
      <table className="w-full border-collapse text-[13px] tabular-nums">
        <thead className="sticky top-0 z-[1] bg-[var(--sheet)] text-soft shadow-[0_1px_0_var(--line)]"><tr>{COLS.map(([key, name, right]) => {
          const on = sort.key === key, Arrow = sort.down ? ArrowDown : ArrowUp;
          return <th key={key} scope="col" aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined} className="p-0 font-medium"><button type="button" onClick={() => setSort({ key, down: on ? !sort.down : key === 'at' })} className={cx('flex min-h-9 w-full items-center gap-1 px-2.5 whitespace-nowrap hover:text-ink', right && 'justify-end', on && 'text-ink')}>{name}{on && <Arrow aria-hidden="true" className="size-3 text-amber" />}</button></th>;
        })}</tr></thead>
        <tbody>{rows.slice(0, n).map((p) => {
          const on = open && open.hex === p.hex && open.at === p.at;
          return (
            <tr key={`${p.hex} ${p.at}`} aria-current={on || undefined} onClick={() => setOpen(on ? null : p)} className={cx('h-[30px] cursor-pointer border-b border-[rgb(255_255_255/0.06)] whitespace-nowrap hover:bg-tint', on && 'bg-tint shadow-[inset_3px_0_0_var(--amber)]')}>
              <td className="px-2.5"><button type="button" className="min-h-[28px]">{midnight(p.at) === midnight(now) ? '' : `${shortDate(p.at, now)}, `}{hhmm(p.at)}</button></td>
              <td className="px-2.5 font-medium">{p.callsign ?? p.registration ?? p.hex.toUpperCase()}</td>
              <td className="px-2.5 text-soft">{typeNames(p.type, p.model)?.short ?? '–'}</td>
              <td className="max-w-[220px] truncate px-2.5 text-soft">{p.origin && p.destination ? `${p.originCity ?? p.origin} to ${p.destinationCity ?? p.destination}` : '–'}</td>
              <td className="px-2.5 text-right">{km(p.dist)}</td><td className="px-2.5 text-right">{compass(p.bearing)}</td><td className="px-2.5 text-right">{Math.round(p.maxElev)}°</td>
              <td className="px-2.5 text-right">{number.format(Math.round(p.alt / 10) * 10)} m</td>
            </tr>
          );
        })}</tbody>
      </table>
      {!rows.length && <p className="p-8 text-center text-sm text-soft">No pass fits.</p>}
      {rows.length > n && <button type="button" onClick={() => setN(n + ROWS)} className="min-h-11 w-full text-[13px] text-soft hover:text-ink">Show {number.format(Math.min(ROWS, rows.length - n))} more of {number.format(rows.length)}</button>}
    </div>
  );
}
