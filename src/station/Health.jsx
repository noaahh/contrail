import { useCallback, useMemo, useState } from 'react';
import { CircleAlert, CircleCheck, CirclePause, LoaderCircle } from 'lucide-react';
import { readHealth } from '../api.js';
import { age } from '../../core/compare.js';
import { nowState, SPANS, STATES, steps, stretches } from '../../core/health.js';
import { DAY_MS, hhmm, shortDate } from '../../core/time.js';
import { number } from '../../core/words.js';
import { Asking, Choice, colorOf, Heading, Mark, usePoll, useServerNow } from './parts.jsx';
import { useWidth } from '../ui/hooks.js';

const L = 44, R = 8;
// Every state has a look of its own beside its colour: whole, half, notched, thin, nothing.
const LOOK = {
  ok: { background: '#3f9d86' }, some: { background: 'repeating-linear-gradient(90deg, #3f9d86 0 4px, #e0705c 4px 8px)' }, failed: { background: '#e0705c' },
  paused: { background: 'linear-gradient(var(--soft), var(--soft)) center / 100% 2px no-repeat', opacity: 0.7 }, off: { background: 'repeating-linear-gradient(90deg, var(--line) 0 2px, transparent 2px 6px)' },
};
const ICON = { ok: CircleCheck, failed: CircleAlert, paused: CirclePause, waiting: LoaderCircle };

export function Health() {
  const [span, setSpan] = useState('1h'), load = useCallback(() => readHealth(span), [span]);
  const answer = usePoll(load, 5000), { data, error } = answer, now = useServerNow(answer);
  const series = useMemo(() => data && data.sources.map((s) => ({ source: s, list: steps(data.by[s.id], { from: data.from, to: data.now, step: data.step, since: data.since }) })), [data]);
  const [ref, width] = useWidth(), [at, setAt] = useState(null);
  const ready = !!data;
  const own = series?.filter((x) => x.source.can.stats) ?? [], hears = series?.filter((x) => x.source.can.reception) ?? [];
  const i = at != null && ready ? Math.min(series[0].list.length - 1, Math.max(0, at)) : null;
  const move = (e) => { const r = e.currentTarget.getBoundingClientRect(), n = series?.[0]?.list.length ?? 0; if (n) setAt(Math.floor(((e.clientX - r.left - L) / (r.width - L - R)) * n)); };
  const chart = { width, i };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pb-6">
      {!ready ? <Asking error={error} /> : <>
        <Sources sources={data.sources} now={now} lost={error && answer.at} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Choice label="How far back" options={SPANS} value={span} onChange={setSpan} />
          <p role="status" className="text-[13px] text-soft tabular-nums">{i != null ? `${when(series[0].list[i].t, data)}, ${data.step / 60000} min` : data.since > data.from ? `Recording since ${when(data.since, data)}. Nothing is drawn before that.` : 'Point at the charts to read a moment.'}</p>
        </div>
      </>}
      <div ref={ref} className="flex flex-col gap-5" onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {ready && width > 0 && <>
          <States series={series} step={data.step} {...chart} />
          {own.length > 0 && <Lines title="Messages" unit="a second" field="msgRate" series={own} {...chart} />}
          <Lines title="Planes" unit="with a position" field="planes" series={series} {...chart} />
          {hears.length > 0 && <Lines title="Planes heard" unit="with or without a position" field="heard" series={hears} {...chart} />}
          {own.some((x) => x.list.some((s) => s.cpu != null)) && <Lines title="Decoder" unit="% of a processor core" field="cpu" series={own} {...chart} />}
          {own.some((x) => x.list.some((s) => s.noise != null)) && <Lines title="Noise" unit="dBFS, lower is quieter" field="noise" series={own} {...chart} />}
          <Axis data={data} width={width} />
        </>}
      </div>
      {ready && <Numbers series={series} data={data} />}
      {ready && !own.length && <p className="max-w-[80ch] text-[13px] leading-relaxed text-soft">A receiver of your own adds its message rate, noise and the load of its decoder here.</p>}
    </div>
  );
}

const when = (t, { now }) => (now - t < DAY_MS ? hhmm(t) : `${shortDate(t, now)}, ${hhmm(t)}`);

function Sources({ sources, now, lost }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-3">
      {sources.map((s) => {
        const st = lost ? { key: 'waiting', words: 'The server itself is not answering' } : nowState(s, now), Icon = ICON[st.key];
        return (
          <li key={s.id} className="rounded-xl bg-tint px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex min-w-0 items-center gap-2 text-[15px] font-semibold"><Mark source={s} /><span className="truncate">{s.id}</span></h2>
              <p className="flex shrink-0 items-center gap-1.5 text-[13px]"><Icon aria-hidden="true" className="size-4" style={{ color: st.key === 'ok' ? '#5fc4aa' : st.key === 'failed' ? '#ff917d' : 'var(--soft)' }} />{st.words}</p>
            </div>
            <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[13px] tabular-nums">
              {[['Last answer', s.at ? `${age(now - s.at)} ago` : 'never'], ['Asked every', age(s.intervalMs)], ['Planes', s.count],
                s.heard != null && ['Heard', `${s.heard}, ${s.unplaced} without a position`], s.msgRate != null && ['Messages', `${number.format(Math.round(s.msgRate))} a second`]].filter(Boolean)
                .map(([k, v]) => <div key={k}><dt className="inline text-soft">{k} </dt><dd className="inline">{v}</dd></div>)}
            </dl>
            {s.error && <p className="mt-1.5 text-[13px] break-words text-[#ff917d]">{s.error}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function States({ series, step, width, i }) {
  const W = width - L - R, n = series[0].list.length, t0 = series[0].list[0].t, x = (t) => ((t - t0) / step / n) * W;
  const seen = Object.keys(STATES).filter((k) => series.some((s) => s.list.some((r) => r.state === k)));
  return (
    <section aria-label="Contact">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-6"><Heading>Contact</Heading>
        <p className="flex flex-wrap gap-x-4 text-[13px] text-soft">{seen.map((k) => <span key={k} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-[2px]" style={LOOK[k]} />{STATES[k]}</span>)}</p>
      </div>
      {series.map(({ source, list }) => (
        <div key={source.id} className="mb-1.5">
          <p className="mb-0.5 flex items-center gap-1.5 text-[13px] text-soft" style={{ paddingLeft: L }}><Mark source={source} />{source.id}{i != null && list[i].state && <span className="text-ink">{STATES[list[i].state]}{list[i].polls ? `, ${list[i].polls - list[i].fails} of ${list[i].polls} answered` : ''}</span>}</p>
          <div className="relative h-3" style={{ marginLeft: L, width: W }} role="img" aria-label={stretches(list, step).filter((r) => r.state).map((r) => `${STATES[r.state]} from ${hhmm(r.from)}`).join(', ')}>
            {stretches(list, step).filter((r) => r.state).map((r) => <span key={r.from} className="absolute inset-y-0 rounded-[2px]" style={{ left: x(r.from), width: Math.max(1, x(r.to) - x(r.from) - 1), ...LOOK[r.state] }} />)}
          </div>
        </div>
      ))}
    </section>
  );
}

// A round number at or above v, for the top of the axis.
const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 3, 5, 10].map((k) => k * p).find((k) => k >= v - 1e-9); };
const CH = 84;
function Lines({ title, unit, field, series, width, i }) {
  const W = width - L - R, n = series[0].list.length, all = series.flatMap((s) => s.list.map((r) => r[field])).filter((v) => v != null);
  const below = Math.max(...all) <= 0, lo = below ? -nice(-Math.min(...all)) : 0, hi = below ? 0 : nice(Math.max(1, ...all));
  if (!all.length) return <section aria-label={title}><Heading note="nothing recorded in this time">{title}</Heading></section>;
  const x = (k) => L + ((k + 0.5) / n) * W, y = (v) => 4 + (1 - (v - lo) / (hi - lo)) * CH;
  const show = (v) => (v == null ? 'no data' : Math.abs(v) < 20 ? v.toFixed(1) : number.format(Math.round(v)));
  return (
    <section aria-label={title}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-6"><Heading note={unit}>{title}</Heading>
        <p className="flex gap-x-4 text-[13px] text-soft tabular-nums">{series.map(({ source, list }) => <span key={source.id} className="flex items-center gap-1.5"><Mark source={source} />{source.id} <span className="min-w-12 text-ink">{show(list[i ?? list.findLastIndex((r) => r[field] != null)]?.[field])}</span></span>)}</p>
      </div>
      <svg width={width} height={CH + 8} className="block" role="img" aria-label={`${title}, ${unit}. The numbers are in the table below.`}>
        {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1={L} x2={L + W} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeOpacity={v === lo ? 1 : 0.4} /><text x={L - 8} y={y(v)} dy="0.35em" textAnchor="end" fontSize="11" fill="var(--soft)">{number.format(v)}</text></g>)}
        {series.map(({ source, list }) => (
          <g key={source.id}>
            <path d={list.map((r, k) => (r[field] == null ? '' : `${list[k - 1]?.[field] == null ? 'M' : 'L'}${x(k).toFixed(1)} ${y(r[field]).toFixed(1)}`)).join('')} fill="none" stroke={colorOf(source)} strokeWidth="2" strokeLinejoin="round" />
            {list.map((r, k) => r[field] != null && list[k - 1]?.[field] == null && list[k + 1]?.[field] == null && <circle key={k} cx={x(k)} cy={y(r[field])} r="2" fill={colorOf(source)} />)}
            {i != null && list[i][field] != null && <circle cx={x(i)} cy={y(list[i][field])} r="4" fill={colorOf(source)} stroke="var(--sheet)" strokeWidth="2" />}
          </g>
        ))}
        {i != null && <line x1={x(i)} x2={x(i)} y1="0" y2={CH + 8} stroke="var(--ink)" strokeOpacity="0.4" />}
      </svg>
    </section>
  );
}

function Axis({ data, width }) {
  const n = 6, at = (k) => data.from + ((data.now - data.from) * k) / n;
  return <div aria-hidden="true" className="-mt-4 flex justify-between text-[11px] text-soft tabular-nums" style={{ paddingLeft: L, paddingRight: R, width }}>{Array.from({ length: n + 1 }, (_, k) => <span key={k}>{when(at(k), data)}</span>)}</div>;
}

const COLS = [['msgRate', 'Messages a second'], ['planes', 'Planes'], ['heard', 'Heard'], ['cpu', 'Decoder %'], ['noise', 'Noise dBFS']];
function Numbers({ series, data }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="text-[13px]">
      <summary className="min-h-8 text-soft hover:text-ink">The same as a table</summary>
      {open && series.map(({ source, list }) => {
        const cols = COLS.filter(([k]) => list.some((r) => r[k] != null));
        return (
          <table key={source.id} className="mt-3 w-full max-w-[900px] tabular-nums">
            <caption className="pb-1 text-left font-medium">{source.id}</caption>
            <thead className="text-soft"><tr>{['Time', 'Contact', ...cols.map((c) => c[1])].map((h, k) => <th key={h} scope="col" className={`font-normal ${k < 2 ? 'text-left' : 'text-right'}`}>{h}</th>)}</tr></thead>
            <tbody>{list.filter((r) => r.state).reverse().map((r) => <tr key={r.t} className="border-t border-[rgb(255_255_255/0.08)]"><th scope="row" className="py-1 text-left font-normal">{when(r.t, data)}</th><td>{STATES[r.state]}</td>{cols.map(([k]) => <td key={k} className="text-right">{r[k] == null ? '–' : r[k].toFixed(1)}</td>)}</tr>)}</tbody>
          </table>
        );
      })}
    </details>
  );
}
