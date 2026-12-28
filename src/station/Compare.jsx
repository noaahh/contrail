import { memo, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { readCompare } from '../api.js';
import { actions } from '../store.js';
import { openSky, openStation } from '../area.js';
import { age, GROUPS, groupOf, keepOrder, matches, metres, sortPlanes, stateOf, unplaced, viaWords, whyFrom } from '../../core/compare.js';
import { compass, number } from '../../core/words.js';
import { useStore } from '../ui/hooks.js';
import { Button, cx } from '../ui/bits.jsx';
import { Asking, colorOf, Heading, Mark, usePoll } from './parts.jsx';
import { choose } from './Station.jsx';

const TRAIL_MS = 120000;
const DASH = <span className="text-soft/50">–</span>;
const feet = (alt) => (alt == null ? null : alt === 'ground' ? 'ground' : number.format(alt));

// How old each source's position of each plane was, a second at a time since the page was opened.
function useTrails({ data }) {
  const trails = useRef({ now: 0, by: new Map() }).current;
  if (data && data.now !== trails.now) {
    trails.now = data.now;
    const here = new Set();
    for (const p of data.planes) {
      here.add(p.hex);
      const list = trails.by.get(p.hex) ?? [];
      list.push({ t: data.now, ages: Object.fromEntries(Object.entries(p.by).map(([id, c]) => [id, c.posAt == null ? null : data.now - c.posAt])) });
      while (list[0].t < data.now - TRAIL_MS) list.shift();
      trails.by.set(p.hex, list);
    }
    for (const hex of trails.by.keys()) if (!here.has(hex)) trails.by.delete(hex);
  }
  return trails.by;
}

export function Compare() {
  const answer = usePoll(readCompare, 1000), { data, error } = answer, trails = useTrails(answer);
  const traced = useStore((s) => s.traced);
  const [sort, setSort] = useState({ key: 'dist', down: false }), [group, setGroup] = useState(null), [mute, setMute] = useState(false), [words, setWords] = useState('');
  const [held, setHeld] = useState(false), order = useRef([]);
  if (!data) return <Asking error={error} />;
  const { sources, now } = data, own = sources.some((s) => s.own);
  const counts = Object.fromEntries(GROUPS.map((g) => [g.key, 0]));
  for (const p of data.planes) counts[groupOf(p, sources)]++;
  const shown = data.planes.filter((p) => (!group || groupOf(p, sources) === group) && (!mute || unplaced(p)) && matches(p, words));
  const rows = held ? keepOrder(sortPlanes(shown, sort), order.current) : sortPlanes(shown, sort);
  order.current = rows.map((p) => p.hex);
  const plane = data.planes.find((p) => p.hex === traced);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-6 pb-6">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        {own ? <Overlap counts={counts} group={group} setGroup={setGroup} sources={sources} />
          : <p className="max-w-[80ch] flex-1 text-sm leading-relaxed text-soft">You have no receiver of your own yet, so this is only what {sources.map((s) => s.id).join(' and ')} has. With one, each plane gets a second set of numbers here: how fresh your antenna has it, how loud it is, and who is right.</p>}
        <div className="ml-auto flex items-center gap-4">
          {own && <label className="flex min-h-9 items-center gap-2 text-[13px] text-soft"><input type="checkbox" checked={mute} onChange={(e) => setMute(e.target.checked)} className="size-4 accent-[var(--amber)]" />Without a position ({data.planes.filter(unplaced).length})</label>}
          <input type="search" aria-label="Find a plane" placeholder="Callsign, type, address" value={words} onChange={(e) => setWords(e.target.value)}
            className="min-h-9 w-48 rounded-lg border border-line bg-transparent px-3 text-[13px] text-ink placeholder:text-soft" />
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_340px] gap-5 max-[1399px]:grid-cols-[minmax(0,1fr)_272px]">
        <div className="flex min-h-0 flex-col">
          <Table rows={rows} sources={sources} now={now} sort={sort} setSort={setSort} traced={traced} setHeld={setHeld} />
          <p role="status" className="pt-2 text-[13px] text-soft">
            {error ? `The server is not answering. These are the planes of ${age(Date.now() - answer.at)} ago.`
              : `${rows.length} of ${data.planes.length} planes. ${held ? 'The order stands still while you are in the table.' : 'The coloured dot marks the position the sky is drawn from.'}`}
          </p>
        </div>
        <aside aria-label="The chosen plane" className="min-h-0 overflow-y-auto rounded-xl bg-tint p-4">
          {plane ? <Inspect plane={plane} sources={sources} now={now} trail={trails.get(plane.hex)} />
            : <Typical planes={data.planes} sources={sources} now={now} gone={traced} />}
        </aside>
      </div>
    </div>
  );
}

// Who has how many, to scale. Each part shows only its planes.
function Overlap({ counts, group, setGroup, sources }) {
  const color = { yours: colorOf({ own: true }), theirs: colorOf({ own: false }) };
  const fill = { ...color, both: `repeating-linear-gradient(90deg, ${color.yours} 0 6px, ${color.theirs} 6px 12px)` };
  const shown = sources.some((s) => !s.own) ? ['yours', 'both', 'theirs'] : ['yours'];
  return (
    <div role="group" aria-label="Who has the planes" className="flex min-w-[420px] flex-1 gap-0.5">
      {shown.map((key) => (
        <button key={key} type="button" aria-pressed={group === key} onClick={() => setGroup(group === key ? null : key)}
          className={cx('min-w-[132px] rounded-md px-1 pb-1 text-left', group && group !== key && 'opacity-50')} style={{ flexGrow: Math.max(counts[key], 0.01), flexBasis: 0 }}>
          <span className="flex items-baseline gap-2 pb-1.5"><span className="font-heading text-xl font-semibold tabular-nums">{counts[key]}</span><span className="truncate text-[13px] text-soft">{GROUPS.find((g) => g.key === key).name}</span></span>
          <span className={cx('block h-1.5 rounded-sm', group === key && 'ring-2 ring-ink')} style={{ background: fill[key] }} />
        </button>
      ))}
    </div>
  );
}

// On a small screen the type, the last message and the number of messages are only told of the chosen plane.
const NARROW = 'max-[1399px]:hidden', roomy = (key) => /^(type$|heardAt:|messages:)/.test(key) && NARROW;
const PLANE = [['plane', 'Plane', 'left'], ['type', 'Type', 'left'], ['dist', 'Distance'], ['el', 'Direction'], ['alt', 'Altitude ft']];
const columns = (s) => (s.can.reception ? [['posAt', 'Position'], ['heardAt', 'Message'], ['level', 'Level dBFS'], ['messages', 'Messages']] : [['posAt', 'Position']]).map(([f, name]) => [`${f}:${s.id}`, name]);

function Table({ rows, sources, now, sort, setSort, traced, setHeld }) {
  const Head = ([key, name, side = 'right'], first) => {
    const on = sort.key === key, Arrow = sort.down ? ArrowDown : ArrowUp;
    return (
      <th key={key} scope="col" aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined} className={cx('p-0 font-medium', first && 'border-l border-line', roomy(key))}>
        <button type="button" onClick={() => setSort({ key, down: on && !sort.down })} className={cx('flex min-h-8 w-full items-center gap-1 px-2.5 max-[1399px]:px-2 whitespace-nowrap hover:text-ink', side === 'right' ? 'justify-end' : '', on && 'text-ink')}>
          {name}{on && <Arrow aria-hidden="true" className="size-3 text-amber" />}
        </button>
      </th>
    );
  };
  const two = sources.length > 1;
  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-line" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false); }}>
      <table className="w-full border-collapse text-[13px] tabular-nums">
        <thead className="sticky top-0 z-[1] bg-[var(--sheet)] text-soft shadow-[0_1px_0_var(--line)]">
          <tr>
            <th className={NARROW} /><th colSpan={PLANE.length - 1} />
            {sources.map((s) => <th key={s.id} scope="colgroup" colSpan={Math.min(2, columns(s).length)} className="border-l border-line px-2.5 pt-2 text-left font-medium text-ink"><span className="flex items-center gap-1.5 whitespace-nowrap"><Mark source={s} /><span className="truncate max-[1399px]:max-w-[84px]">{s.id}</span></span></th>).flatMap((th, i) => [th, sources[i].can.reception && <th key={`${sources[i].id} more`} colSpan={2} className={NARROW} />])}
            {two && <th className="border-l border-line" />}
          </tr>
          <tr>{PLANE.map((c) => Head(c))}{sources.map((s) => columns(s).map((c, i) => Head(c, i === 0)))}{two && Head(['apart', 'Apart'], true)}</tr>
        </thead>
        <tbody>{rows.map((p) => <Row key={p.hex} p={p} sources={sources} now={now} two={two} on={p.hex === traced} />)}</tbody>
      </table>
      {!rows.length && <p className="p-8 text-center text-sm text-soft">No plane fits.</p>}
    </div>
  );
}

const cell = 'h-[30px] px-2.5 max-[1399px]:px-2 text-right whitespace-nowrap';
const Row = memo(function Row({ p, sources, now, two, on }) {
  return (
    <tr aria-current={on || undefined} onClick={() => choose(on ? null : p.hex)} className={cx('cursor-pointer border-b border-[rgb(255_255_255/0.06)] hover:bg-tint', on && 'bg-tint shadow-[inset_3px_0_0_var(--amber)]')}>
      <th scope="row" className="h-[30px] pl-2.5 text-left font-medium text-ink"><button type="button" className="min-h-[28px] whitespace-nowrap">{p.callsign ?? <span className="font-mono text-xs text-soft">{p.hex.toUpperCase()}</span>}</button></th>
      <td className={cx('px-2.5 text-soft', NARROW)}>{p.type ?? DASH}</td>
      <td className={cell}>{p.dist == null ? DASH : `${(p.dist / 1000).toFixed(0)} km`}</td>
      <td className={cell}>{p.el == null ? DASH : <>{compass(p.az)} <span className={p.hidden ? 'text-soft' : ''}>{p.el.toFixed(1)}°</span>{p.hidden && <span className="sr-only">, behind {p.hidden === 'hill' ? 'a hill' : 'something near'}</span>}</>}</td>
      <td className={cell}>{feet(p.alt) ?? DASH}</td>
      {sources.map((s) => <Cells key={s.id} s={s} c={p.by[s.id]} now={now} drawn={p.from === s.id} />)}
      {two && <td className={cx(cell, 'border-l border-line')}>{p.apart == null ? DASH : metres(p.apart)}</td>}
    </tr>
  );
});

function Cells({ s, c, now, drawn }) {
  const state = stateOf(c), first = cx(cell, 'border-l border-line');
  const pos = state === 'placed' ? <span className="inline-flex items-center gap-1.5">{drawn && <><span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: colorOf(s) }} /><span className="sr-only">Drawn: </span></>}<span className={drawn ? 'text-ink' : 'text-soft'}>{age(now - c.posAt)}</span></span>
    : state === 'heard' ? <span className="text-soft">none</span> : DASH;
  if (!s.can.reception) return <td className={first}>{pos}</td>;
  return (
    <>
      <td className={first}>{pos}</td>
      <td className={cx(cell, NARROW)}>{c?.heardAt == null ? DASH : age(now - c.heardAt)}</td>
      <td className={cell}>{c?.level == null ? DASH : <span className="inline-flex items-center gap-2"><Level level={c.level} />{c.level.toFixed(1)}</span>}</td>
      <td className={cx(cell, NARROW)}>{c?.messages == null ? DASH : number.format(c.messages)}</td>
    </>
  );
}
// From -40, about where nothing is left to hear, to 0, the loudest there can be.
const Level = ({ level }) => <span aria-hidden="true" className="h-1.5 w-12 overflow-hidden rounded-sm bg-tint max-[1399px]:hidden"><span className="block h-full" style={{ width: `${Math.max(3, 100 + level * 2.5)}%`, background: 'var(--yours)' }} /></span>;

const median = (list) => { const s = list.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
// Nothing chosen: what is usual, to hold a single plane against.
function Typical({ planes, sources, now, gone }) {
  return (
    <div className="flex flex-col gap-4">
      <Heading>What is usual right now</Heading>
      {gone && <p className="text-[13px] text-soft">The plane you had chosen is out of everybody’s hearing.</p>}
      {sources.map((s) => {
        const cells = planes.map((p) => p.by[s.id]).filter(Boolean), placed = cells.filter((c) => c.posAt != null);
        const rows = [['Planes', cells.length], ['With a position', placed.length], ['Position age, median', placed.length ? age(median(placed.map((c) => now - c.posAt))) : '–'],
          ...(s.can.reception ? [['Level, median', median(cells.map((c) => c.level)) == null ? '–' : `${median(cells.map((c) => c.level)).toFixed(1)} dBFS`]] : [])];
        return (
          <section key={s.id} aria-label={s.id}>
            <h3 className="mb-1.5 flex items-center gap-2 text-sm font-medium"><Mark source={s} />{s.id}</h3>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-[13px]">{rows.map(([k, v]) => [<dt key={k} className="text-soft">{k}</dt>, <dd key={`${k}v`} className="text-right tabular-nums">{v}</dd>])}</dl>
          </section>
        );
      })}
      <p className="text-[13px] leading-relaxed text-soft">Choose a plane to see what each source says about it. It stays chosen on the map.</p>
    </div>
  );
}

const FIELDS = [
  ['Position', (c, now) => c.posAt != null && `${age(now - c.posAt)} old`], ['Last message', (c, now) => c.heardAt != null && `${age(now - c.heardAt)} ago`],
  ['Level', (c) => c.level != null && `${c.level.toFixed(1)} dBFS`], ['Messages', (c) => c.messages != null && number.format(c.messages)], ['Sent as', (c) => viaWords(c.via)],
  ['Latitude', (c) => c.lat?.toFixed(5)], ['Longitude', (c) => c.lon?.toFixed(5)], ['Altitude', (c) => (c.alt === 'ground' ? 'ground' : c.alt != null && `${feet(c.alt)} ft`)],
  ['Speed', (c) => c.gs != null && `${Math.round(c.gs)} kt`], ['Track', (c) => c.track != null && `${Math.round(c.track)}°`],
];
function Inspect({ plane: p, sources, now, trail }) {
  const inSky = useStore((s) => s.sky.some((x) => x.hex === p.hex)), has = sources.filter((s) => p.by[s.id]);
  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-heading text-xl font-semibold">{p.callsign ?? p.hex.toUpperCase()}</h2>
          <p className="text-[13px] text-soft">{[p.type, p.registration, p.callsign && p.hex.toUpperCase()].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" aria-label="Choose no plane" onClick={() => choose(null)} className="-mt-1 -mr-1 grid size-9 shrink-0 place-items-center rounded-lg hover:bg-tint"><X className="size-4" /></button>
      </header>
      <p className="text-sm leading-relaxed">{whyFrom(p, now)}{p.apart != null && ` Moved on to the same moment, the two are ${metres(p.apart)} apart.`}</p>
      <Ages trail={trail} sources={has} now={now} />
      <table className="w-full table-fixed text-[13px] tabular-nums">
        <thead><tr><td className="w-[86px]" />{has.map((s) => <th key={s.id} scope="col" className="pb-1 pl-3 text-right font-medium"><span className="inline-flex max-w-full items-center gap-1.5"><Mark source={s} /><span className="truncate">{s.id}</span></span></th>)}</tr></thead>
        <tbody>{FIELDS.map(([name, read]) => {
          const values = has.map((s) => read(p.by[s.id], now) || null);
          return values.some(Boolean) && <tr key={name}><th scope="row" className="py-[3px] text-left font-normal text-soft">{name}</th>{values.map((v, i) => <td key={has[i].id} className="pl-2 text-right whitespace-nowrap">{v ?? DASH}</td>)}</tr>;
        })}</tbody>
      </table>
      {sources.some((s) => s.can.frames && p.by[s.id]) && <Button variant="outline" onClick={() => openStation('signal')}>See its messages</Button>}
      {inSky && <Button variant="amber" onClick={() => { openSky(); actions.setMode?.('overview'); actions.lookAt?.(p.hex); }}>Show it on the map</Button>}
    </div>
  );
}

// The age of each source's position over the last two minutes: a saw, since it grows until the next report.
function Ages({ trail, sources, now }) {
  const W = 308, H = 84, L = 30, top = useMemo(() => Math.max(10000, ...(trail ?? []).flatMap((x) => Object.values(x.ages).filter(Boolean))), [trail, now]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!trail || trail.length < 2 || !sources.some((s) => trail.some((x) => x.ages[s.id] != null))) return null;
  const x = (t) => W - ((now - t) / TRAIL_MS) * (W - L), y = (a) => H - (a / top) * (H - 6);
  const path = (id) => trail.reduce((d, r) => (r.ages[id] == null ? { ...d, pen: 'M' } : { d: `${d.d}${d.pen}${x(r.t).toFixed(1)} ${y(r.ages[id]).toFixed(1)}`, pen: 'L' }), { d: '', pen: 'M' }).d;
  return (
    <figure>
      <figcaption className="mb-1 text-[13px] text-soft">Age of the position, last two minutes</figcaption>
      <svg viewBox={`0 0 ${W} ${H + 1}`} className="w-full" role="img" aria-label={`Age of the position over the last two minutes. Now ${sources.filter((s) => trail.at(-1).ages[s.id] != null).map((s) => `${age(trail.at(-1).ages[s.id])} from ${s.id}`).join(', ')}.`}>
        {[0, top].map((v) => <g key={v}><line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth="1" /><text x={L - 5} y={y(v)} dy={v ? '0.7em' : 0} textAnchor="end" fontSize="10" fill="var(--soft)">{Math.round(v / 1000)} s</text></g>)}
        {sources.map((s) => <path key={s.id} d={path(s.id)} fill="none" stroke={colorOf(s)} strokeWidth="2" strokeLinejoin="round" />)}
      </svg>
    </figure>
  );
}
