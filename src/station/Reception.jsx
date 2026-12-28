import { memo, useCallback, useMemo, useState } from 'react';
import { readCompare, readReception } from '../api.js';
import { AZ_CELL, DIST_CELL, EL_EDGES, elShare, FEW, LEVEL_CELL, LEVEL_MIN, levelColumns, LOOK_MS, RANGES, SECTOR, shareOf, sumCells } from '../../core/reception.js';
import { shortDate } from '../../core/time.js';
import { compass, number, POINTS } from '../../core/words.js';
import { Asking, Choice, Heading, NoReceiver, Pick, usePoll, useWidth } from './parts.jsx';
import { choose } from './Station.jsx';

const DAYS = [{ key: 1, name: 'Today' }, { key: 7, name: '7 days' }, { key: 30, name: '30 days' }, { key: 0, name: 'All' }];
const MEASURES = [{ key: 'share', name: 'Share heard' }, { key: 'heard', name: 'Times heard' }];
const SECTORS = Array.from({ length: 360 / SECTOR }, (_, i) => ({ key: String(i), name: `${i * SECTOR}° to ${(i + 1) * SECTOR}°, ${compass((i + 0.5) * SECTOR)}` }));
const pct = (v) => `${Math.round(v * 100)}%`;
// One hue, dark for little to bright for much. The darkest still stands out from a cell without planes.
const ramp = (v) => `color-mix(in oklab, #e8ab4e ${Math.round(v * 100)}%, #4d3312)`;

export function Reception() {
  const [days, setDays] = useState(7), [measure, setMeasure] = useState('share'), [range, setRange] = useState(null), [sector, setSector] = useState(null), [src, setSrc] = useState(null);
  const load = useCallback(() => readReception(days), [days]);
  const { data, error } = usePoll(load, 15000), live = usePoll(readCompare, 2000).data;
  if (!data) return <Asking error={error} />;
  const own = Object.keys(data.by), id = own.includes(src) ? src : own[0];
  if (!id) return <NoReceiver />;
  const { cells, levels } = data.by[id];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pb-6">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Choice label="What to show" options={MEASURES} value={measure} onChange={setMeasure} />
        <Choice label="How far back" options={DAYS} value={days} onChange={setDays} />
        <Pick label="Distance" value={range ?? ''} onChange={(v) => setRange(v === '' ? null : +v)} options={[{ key: '', name: 'Any' }, ...RANGES.map((r, i) => ({ key: i, name: r.name }))]} />
        <Pick label="Direction" value={sector ?? ''} onChange={(v) => setSector(v === '' ? null : +v)} options={[{ key: '', name: 'All round' }, ...SECTORS]} />
        {own.length > 1 && <Pick label="Receiver" value={id} onChange={setSrc} options={own.map((k) => ({ key: k, name: k }))} />}
        {error && <p role="status" className="text-[13px] text-amber">The server is not answering. This is its last answer.</p>}
      </div>
      <Horizon cells={cells} skyline={data.skyline} horizon={data.horizon} measure={measure} range={range} sector={sector} setSector={setSector} planes={live?.planes} id={id} />
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-8">
        <Levels rows={levels} sector={sector} />
        <ByRange cells={cells} sector={sector} range={range} setRange={setRange} />
      </div>
      <p className="max-w-[100ch] text-[13px] leading-relaxed text-soft">
        Contrail looks every {LOOK_MS / 1000} seconds and counts each plane where it stands{data.since ? `, since ${shortDate(new Date(`${data.since}T00:00`))}` : ''}. The share is of the planes another source had there at that moment, so an empty patch of sky does not count against your antenna. Fewer than {FEW} of them say too little and are left as a dot.
      </p>
    </div>
  );
}

// The horizon unrolled, north to north, as you would see it turning round once. The rows get taller in
// degrees further up, since most planes stand low.
const H = 300, L = 34, FOOT = 22;
function Horizon({ cells, skyline, horizon, measure, range, sector, setSector, planes, id }) {
  const [ref, width] = useWidth(), [at, setAt] = useState(null);
  const sums = useMemo(() => sumCells(cells, range), [cells, range]);
  const W = Math.max(0, width - L), x = (az) => L + (az / 360) * W, y = (el) => H * (1 - elShare(el));
  const c = at && sums.get(`${at.az}|${at.el}`);
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left - L, py = 1 - (e.clientY - r.top) / H, n = EL_EDGES.length - 1;
    setAt(px >= 0 && px < W && py > 0 && py < 1 ? { az: Math.floor((px / W) * 360 / AZ_CELL), el: Math.floor(py * n) } : null);
  };
  const ridge = skyline && `M${x(0)} ${y(skyline[0]).toFixed(1)}${skyline.map((el, i) => `L${x(i + 0.5).toFixed(1)} ${y(el).toFixed(1)}`).join('')}L${x(360)} ${y(skyline[0]).toFixed(1)}`;
  const live = (planes ?? []).filter((p) => p.el != null && (range == null || (p.dist < RANGES[range].to && p.dist >= (RANGES[range - 1]?.to ?? 0))));
  const share = shareOf(c);
  return (
    <figure ref={ref} className="relative">
      <figcaption className="mb-2 flex flex-wrap items-baseline justify-between gap-x-6">
        <Heading note={sector == null ? 'Click a direction to look at it alone.' : undefined}>{measure === 'share' ? 'How much of the traffic you hear, by where it stands' : 'Where you hear planes'}</Heading>
        <Key measure={measure} />
      </figcaption>
      {width > 0 && (
        <svg width={width} height={H + FOOT} role="img" aria-label="The sky around home, by direction and height, with how well the antenna hears there. The table by distance below has the numbers." className="block cursor-pointer"
          onPointerMove={move} onPointerLeave={() => setAt(null)} onClick={() => { if (at) { const s = Math.floor(at.az * AZ_CELL / SECTOR); setSector(s === sector ? null : s); } }}>
          <rect x={L} y="0" width={W} height={H} fill="rgb(255 255 255 / 0.03)" />
          <Cells sums={sums} measure={measure} W={W} />
          {ridge && <><path d={`${ridge}V${H}H${L}Z`} fill="var(--page)" fillOpacity="0.4" /><path d={ridge} fill="none" stroke="var(--ink)" strokeWidth="1.5" strokeOpacity="0.85" /></>}
          {sector != null && <>
            <rect x={L} width={x(sector * SECTOR) - L} height={H} fill="var(--sheet)" fillOpacity="0.65" />
            <rect x={x((sector + 1) * SECTOR)} width={x(360) - x((sector + 1) * SECTOR)} height={H} fill="var(--sheet)" fillOpacity="0.65" />
          </>}
          {live.map((p) => {
            const heard = !!p.by[id];
            return <circle key={p.hex} cx={x(p.az)} cy={y(p.el)} r={heard ? 3.5 : 4} fill={heard ? 'var(--ink)' : 'none'} stroke={heard ? 'var(--sheet)' : 'var(--theirs)'} strokeWidth={heard ? 1.5 : 2}
              onClick={(e) => { e.stopPropagation(); choose(p.hex); }}><title>{`${p.callsign ?? p.hex.toUpperCase()}, ${heard ? 'you hear it' : 'you do not hear it'}`}</title></circle>;
          })}
          {at && <rect x={x(at.az * AZ_CELL)} y={H * (1 - (at.el + 1) / (EL_EDGES.length - 1))} width={W * AZ_CELL / 360} height={H / (EL_EDGES.length - 1)} fill="none" stroke="var(--ink)" pointerEvents="none" />}
          {[0, 2, 5, 10, 20, 45, 90].map((el) => <text key={el} x={L - 6} y={y(el)} dy={el === 90 ? '0.8em' : '0.35em'} textAnchor="end" fontSize="11" fill="var(--soft)">{el}°</text>)}
          {[...POINTS, 'N'].map((p, i) => <text key={i} x={x(i * 45)} y={H + 16} textAnchor={i === 0 ? 'start' : i === 8 ? 'end' : 'middle'} fontSize="11" fill="var(--soft)">{p}</text>)}
        </svg>
      )}
      {at && (
        <div className="pointer-events-none absolute z-[2] w-56 rounded-lg border border-line bg-[var(--sheet)] px-3 py-2 text-[13px]" style={{ left: Math.min(width - 224, Math.max(0, x((at.az + 1) * AZ_CELL) + 8)), top: 40 }}>
          <p className="text-soft">{at.az * AZ_CELL}° to {(at.az + 1) * AZ_CELL}°, {EL_EDGES[at.el]}° to {EL_EDGES[at.el + 1]}° up</p>
          <p className="mt-0.5">{!c ? 'No plane was ever there.' : !c.known ? `Heard ${number.format(c.heard)} times. No other source had it.` : `${number.format(c.both)} of ${number.format(c.known)} heard${share == null ? ', too few to say' : `, ${pct(share)}`}`}</p>
        </div>
      )}
      {horizon !== 'ready' && <p className="mt-1 text-[13px] text-soft">{horizon === 'loading' ? 'The hills are still being worked out. Counting starts once they are.' : 'There is no elevation data, so the horizon is taken as flat.'}</p>}
      {!cells.length && horizon !== 'loading' && <p className="pointer-events-none absolute inset-x-0 top-[150px] text-center text-sm">Nothing counted yet. The first look is at most {LOOK_MS / 1000} seconds away.</p>}
    </figure>
  );
}

const Cells = memo(function Cells({ sums, measure, W }) {
  const n = EL_EDGES.length - 1, w = W * AZ_CELL / 360, h = H / n, list = [...sums.values()];
  const max = Math.log1p(Math.max(1, ...list.map((c) => c.heard)));
  return list.map((c) => {
    const v = measure === 'share' ? shareOf(c) : c.heard ? Math.log1p(c.heard) / max : null, x = L + c.az * w, y = H - (c.el + 1) * h;
    return v == null
      ? <circle key={`${c.az}|${c.el}`} cx={x + w / 2} cy={y + h / 2} r="1.5" fill="var(--soft)" fillOpacity="0.5" />
      : <rect key={`${c.az}|${c.el}`} x={x + 0.5} y={y + 0.5} width={Math.max(1, w - 1)} height={h - 1} fill={ramp(v)} />;
  });
});

const Key = ({ measure }) => (
  <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-soft">
    <span className="flex items-center gap-1.5">{measure === 'share' ? '0%' : 'Few'}<span aria-hidden="true" className="flex">{[0, 0.25, 0.5, 0.75, 1].map((v) => <span key={v} className="h-3 w-5" style={{ background: ramp(v) }} />)}</span>{measure === 'share' ? '100%' : 'Many'}</span>
    <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full bg-ink" />Now, heard</span>
    <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full border-2 border-[var(--theirs)]" />Now, not heard</span>
    <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 bg-ink" />Hills</span>
  </p>
);

const LH = 190;
function Levels({ rows, sector }) {
  const [ref, width] = useWidth(), [at, setAt] = useState(null);
  const cols = useMemo(() => levelColumns(rows, sector), [rows, sector]);
  const far = Math.max(10, (cols.at(-1)?.dist ?? 0) + 1), W = Math.max(0, width - L - 8), n = -LEVEL_MIN / LEVEL_CELL, w = W / far, h = LH / n;
  const x = (d) => L + (d / far) * W, y = (level) => (level / LEVEL_MIN) * LH, c = cols.find((k) => k.dist === at);
  const step = far > 20 ? 5 : 2;
  return (
    <figure ref={ref} className="min-w-0">
      <figcaption className="mb-2"><Heading note={c ? `${c.dist * 10} to ${(c.dist + 1) * 10} km: median ${c.median} dBFS, ${number.format(c.n)} times heard` : sector == null ? 'all round, the line is the median' : SECTORS[sector].name}>Level against distance</Heading></figcaption>
      {width > 0 && (cols.length ? (
        <svg width={width} height={LH + FOOT} role="img" aria-label={`Level against distance. ${cols.filter((_, i) => i % 5 === 0).map((k) => `At ${k.dist * 10} km a median of ${k.median} dBFS`).join('. ')}.`}
          onPointerMove={(e) => setAt(Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / w))} onPointerLeave={() => setAt(null)}>
          {[0, -10, -20, -30, -40].map((l) => <g key={l}><line x1={L} x2={L + W} y1={y(l)} y2={y(l)} stroke="var(--line)" strokeOpacity="0.5" /><text x={L - 6} y={y(l)} dy={l ? '0.35em' : '0.8em'} textAnchor="end" fontSize="11" fill="var(--soft)">{l}</text></g>)}
          {cols.map((k) => { const top = Math.max(...k.levels.values()); return [...k.levels].map(([l, m]) => <rect key={`${k.dist}|${l}`} x={x(k.dist) + 0.5} y={y((l + 1) * LEVEL_CELL) + 0.5} width={Math.max(1, w - 1)} height={h - 1} fill="var(--yours)" fillOpacity={0.15 + 0.6 * (m / top)} />); })}
          <path d={cols.map((k, i) => `${i && cols[i - 1].dist === k.dist - 1 ? 'L' : 'M'}${x(k.dist + 0.5).toFixed(1)} ${y(k.median).toFixed(1)}`).join('')} fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinejoin="round" />
          {c && <line x1={x(c.dist + 0.5)} x2={x(c.dist + 0.5)} y1="0" y2={LH} stroke="var(--ink)" strokeOpacity="0.5" />}
          {Array.from({ length: Math.floor(far / step) + 1 }, (_, i) => i * step).map((d) => <text key={d} x={x(d)} y={LH + 16} textAnchor={d ? 'middle' : 'start'} fontSize="11" fill="var(--soft)">{d * DIST_CELL / 1000}{d ? '' : ' km'}</text>)}
        </svg>
      ) : <p className="py-10 text-sm text-soft">Nothing heard {sector == null ? 'yet' : 'in that direction yet'}.</p>)}
    </figure>
  );
}

function ByRange({ cells, sector, range, setRange }) {
  const rows = useMemo(() => RANGES.map((r, i) => {
    const t = { heard: 0, known: 0, both: 0 };
    for (const [az, , k, heard, known, both] of cells) if (k === i && (sector == null || Math.floor(az * AZ_CELL / SECTOR) === sector)) { t.heard += heard; t.known += known; t.both += both; }
    return { ...r, ...t, share: shareOf(t) };
  }), [cells, sector]);
  return (
    <section className="min-w-0">
      <div className="mb-2"><Heading note={sector == null ? 'all round' : SECTORS[sector].name}>Heard, by distance</Heading></div>
      <table className="w-full text-[13px] tabular-nums">
        <thead className="text-soft"><tr><th scope="col" className="text-left font-normal">Distance</th><th scope="col" className="text-left font-normal">Share heard</th><th scope="col" className="text-right font-normal">Heard</th><th scope="col" className="pl-4 text-right font-normal">Known</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.name} className="border-t border-[rgb(255_255_255/0.08)]">
            <th scope="row" className="text-left font-normal"><button type="button" aria-pressed={range === i} onClick={() => setRange(range === i ? null : i)} className="min-h-8 whitespace-nowrap hover:text-amber aria-pressed:text-amber">{r.name}</button></th>
            <td className="w-1/2 px-3"><span className="flex items-center gap-2"><span aria-hidden="true" className="h-2 flex-1 rounded-r bg-tint">{r.share != null && <span className="block h-full rounded-r" style={{ width: pct(r.share), background: 'var(--yours)' }} />}</span><span className="w-9 text-right">{r.share == null ? '–' : pct(r.share)}</span></span></td>
            <td className="text-right">{number.format(r.both)}</td><td className="pl-4 text-right text-soft">{number.format(r.known)}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}
