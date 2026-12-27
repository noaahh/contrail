import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { actions, store } from '../store.js';
import { SkyConditions } from './SkyConditions.jsx';
import { readHistory } from '../api.js';
import { dayName, daySlice, furthestBack, hourStrip, timeline, todayLine } from '../../core/tonight.js';
import { conditionsSummary } from '../conditions.js';
import { sunTimes, twilightLine } from '../../core/sun.js';
import { skyNow } from '../clock.js';
import { stats, useStore } from './hooks.js';
import { Eyebrow, cx } from './bits.jsx';
import { Panel } from './Panel.jsx';
import { PassSnapshot } from './PassSnapshot.jsx';
import { SkyPlot } from './SkyPlot.jsx';

const LIMIT = 500; // the most passes /api/history sends at once

// One page of the passes the server recorded over home: today (refreshed every minute while
// shown) or a day `back` days ago. Older days ask with an upper bound (until, exclusive), so a
// busy present does not push them out of the LIMIT. Newest first, so a capped day is missing its
// earliest passes. Away from home there are none: the server records only there.
function useHistory(away, back) {
  const [h, setH] = useState(null);
  useEffect(() => {
    if (away) { setH({ away: true, passes: [] }); return; }
    setH(null);
    let live = true;
    const load = () => {
      const slice = daySlice(back, Date.now());
      readHistory(LIMIT, slice.start, back ? slice.end : undefined).then(
        (r) => live && setH({ slice, today: r.today, capped: r.passes.length >= LIMIT, passes: r.passes }),
        (e) => { console.warn('history unavailable', e); if (live) setH((x) => x ?? { failed: true, passes: [] }); },
      );
    };
    load();
    const id = back ? 0 : setInterval(load, 60000);
    return () => { live = false; clearInterval(id); };
  }, [away, back]);
  return h;
}

// title: the panel's heading. conditions(pass): optional, rendered in a pass's detail.
export function TonightPanel({ log, wide, title = 'Sky timeline', conditions }) {
  return <Panel title={title} wide={wide}><Timeline log={log} conditions={conditions} /></Panel>;
}

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// When it gets dark (or light) at home, from sun.js. Recomputed once a minute at most.
function useTwilight() {
  const home = useStore((s) => s.home), minute = useStore(() => Math.floor(skyNow() / 60000));
  return useMemo(() => {
    if (!home) return null;
    const now = skyNow(), noon = new Date(now); noon.setHours(12, 0, 0, 0);
    const today = sunTimes(noon.getTime(), home.lat, home.lon), tomorrow = sunTimes(noon.getTime() + 86400000, home.lat, home.lon);
    return twilightLine(today, tomorrow, now, hhmm);
  }, [home, minute]); // eslint-disable-line react-hooks/exhaustive-deps
}

const narrow = () => !matchMedia('(min-width: 768px)').matches;
const pick = (hex) => { actions.select?.(hex, { look: true }); if (narrow()) store.set({ panel: null }); };

// Coming up, now, passed over you: one list. Used by the drawer and the phone sheet.
export function Timeline({ log, conditions }) {
  const passes = useStore((s) => s.passes), summary = useStore((s) => conditionsSummary(s.airports));
  const sunLine = useTwilight();
  const atHome = useStore((s) => s.where?.atHome ?? true), away = useStore((s) => !!s.where?.away);
  const [back, setBack] = useState(0);
  const [tab, setTab] = useState('Upcoming');
  const history = useHistory(away || tab !== 'History', back), st = stats.use();
  const coming = useMemo(() => timeline({ passes, stats: atHome ? st : null }).coming, [passes, atHome, st]);
  const passed = useMemo(() => timeline({ history: history?.passes, log: log.log, stats: st }).passed, [history, log.log, st]);
  const today = !away && !back && todayLine(st, history?.today);
  return (
    <div className="flex flex-col gap-4 pt-1">
      <div role="group" aria-label="Timeline view" className="flex rounded-xl bg-tint p-1">
        {['Upcoming', 'History', 'Light & sky'].map((name) => (
          <button key={name} type="button" className="min-h-11 flex-1 rounded-lg text-sm text-soft aria-pressed:bg-tint aria-pressed:text-amber"
            aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>
        ))}
      </div>
      {tab === 'Light & sky' && <SkyConditions />}
      {tab === 'Upcoming' && <>
      {(summary || sunLine) && <p className="text-sm leading-relaxed text-soft">{[summary, sunLine].filter(Boolean).join(' ')}</p>}
      <Eyebrow accent>Coming up</Eyebrow>
      {coming.length
        ? <ul className="flex flex-col gap-1">{coming.map((p) => (
          <li key={p.hex}>
            <button type="button" onClick={() => pick(p.hex)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-tint px-3.5 py-3 text-left hover:brightness-125">
              <span className="min-w-0">
                <span className={cx('block truncate text-[15px] font-semibold', p.rare ? 'text-amber' : 'text-ink')}>{p.who}</span>
                <span className="block truncate text-[13px] text-soft">{p.where}{p.rare ? ' · rare here' : ''}{p.sunlit ? ' · still in sunlight' : ''}</span>
              </span>
              <span className="font-heading text-lg whitespace-nowrap text-ink tabular-nums">{p.when}</span>
            </button>
          </li>
        ))}</ul>
        : <p className="text-sm text-soft">Nothing is heading over you in the next 20 minutes.</p>}
      </>}
      {tab === 'History' && <>
      <div className="flex items-center gap-2.5 text-xs font-medium tracking-[0.1em] uppercase" role="separator">
        <span className="h-px flex-1 bg-line" />Now {hhmm(skyNow())}<span className="h-px flex-1 bg-line" />
      </div>
      <Eyebrow>{atHome ? 'Passed over you' : 'Passed over home'}</Eyebrow>
      <Archive rows={passed} history={history} back={back} setBack={setBack} st={st} log={log} atHome={atHome} conditions={conditions} />
      {today && <p className="mt-2 text-[13px] text-soft">{today}</p>}
      </>}
    </div>
  );
}

// What passed: a day at a time, as a sky map, passes per hour and a list. Any row opens the pass
// as it was recorded, and it stays open while the list refreshes underneath.
function Archive({ rows, history, back, setBack, st, log, atHome, conditions }) {
  const sky = useStore((s) => s.sky);
  const [hour, setHour] = useState(null), [open, setOpen] = useState(null);
  const now = Date.now();
  if (history?.away) return <p className="text-sm text-soft">Passes are recorded over home, so none are listed while you are away.</p>;
  const maxBack = st?.totals ? furthestBack(st.totals.since, now) : 7;
  const go = (b) => { setBack(b); setHour(null); setOpen(null); };
  const day = back ? dayName(daySlice(back, now).start, now) : 'Today';
  const strip = history?.slice ? hourStrip(history.passes, history.slice, now) : [];
  const shown = hour == null ? rows : rows.filter((r) => r.pass.at >= hour && r.pass.at < hour + 3600000);
  const close = () => {
    const key = open.key;
    setOpen(null);
    requestAnimationFrame(() => document.querySelector(`[data-pass="${CSS.escape(key)}"]`)?.focus());
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Earlier day" disabled={back >= maxBack} onClick={() => go(back + 1)}
          className="grid size-11 place-items-center rounded-xl text-ink hover:bg-tint disabled:opacity-40"><ChevronLeft aria-hidden="true" className="size-5" /></button>
        <p aria-live="polite" className="text-center">
          <span className="block font-heading text-lg text-ink">{day}</span>
          {history?.slice && <span className="block text-[13px] text-soft">{rows.length} pass{rows.length === 1 ? '' : 'es'}</span>}
        </p>
        <button type="button" aria-label="Later day" disabled={!back} onClick={() => go(back - 1)}
          className="grid size-11 place-items-center rounded-xl text-ink hover:bg-tint disabled:opacity-40"><ChevronRight aria-hidden="true" className="size-5" /></button>
      </div>
      {!history ? <p className="text-sm text-soft">Looking back…</p>
        : history.failed ? <p className="text-sm text-soft">The pass history is not available right now.</p>
          : !rows.length ? <p className="text-sm text-soft">{empty(back, day)}</p>
            : <>
              <SkyPlot rows={shown} openKey={open?.key} onPick={setOpen} fromHome={!atHome} />
              <Hours strip={strip} hour={hour} setHour={(value) => { setOpen(null); setHour(value); }} now={now} />
              {open && (
                <PassSnapshot row={open} log={log.log} now={now} live={sky.some((x) => x.hex === open.hex)} conditions={conditions}
                  onShow={() => pick(open.hex)} onClose={close} />
              )}
              {history.capped && <p className="text-[13px] text-soft">The server sends at most {LIMIT} passes at a time, so earlier ones from this day are not shown.</p>}
              <Passed rows={shown} open={open} setOpen={setOpen} now={now} />
            </>}
    </div>
  );
}

const empty = (back, day) => (!back
  ? 'Nothing has passed over you today. The server records every pass while it runs.'
  : `Nothing passed over you ${back === 1 ? 'yesterday' : `on ${day}`}.`);

// Passes per hour: a native select for everyone, and bars that do the same for a pointer.
function Hours({ strip, hour, setHour, now }) {
  const max = Math.max(1, ...strip.map((h) => h.n));
  const label = (h) => { const d = dayName(h.start, now); return `${d === 'Today' ? '' : `${d} `}${hhmm(h.start)}`; };
  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden="true" className="flex h-10 items-end gap-px">
        {strip.map((h) => (
          <div key={h.start} onClick={() => setHour(hour === h.start ? null : h.start)} title={`${label(h)}, ${h.n}`}
            className={cx('min-h-0.5 flex-1 cursor-pointer rounded-t-sm', hour === h.start ? 'bg-amber' : 'bg-[rgb(255_255_255/0.28)] hover:bg-[rgb(255_255_255/0.45)]')}
            style={{ height: `${(h.n / max) * 100}%` }} />
        ))}
      </div>
      <label className="flex items-center justify-between gap-3 text-[13px] text-soft">
        Hour
        <select value={hour ?? ''} onChange={(e) => setHour(e.target.value ? Number(e.target.value) : null)}
          className="min-h-11 rounded-xl border border-line bg-transparent px-3 text-sm text-ink">
          <option value="">The whole day</option>
          {strip.map((h) => <option key={h.start} value={h.start}>{label(h)}, {h.n} pass{h.n === 1 ? '' : 'es'}</option>)}
        </select>
      </label>
    </div>
  );
}

// The list, newest first, under a heading per day when the page spans midnight.
function Passed({ rows, open, setOpen, now }) {
  if (!rows.length) return <p className="text-sm text-soft">Nothing passed over you in that hour.</p>;
  const days = [];
  for (const r of rows) {
    const d = dayName(r.pass.at, now);
    if (days.at(-1)?.d !== d) days.push({ d, rows: [] });
    days.at(-1).rows.push(r);
  }
  return days.map(({ d, rows }) => (
    <section key={d} aria-label={days.length > 1 ? d : undefined} className="flex flex-col gap-1">
      {days.length > 1 && <Eyebrow className="mt-1">{d}</Eyebrow>}
      <ul className="flex flex-col gap-1">{rows.map((p) => (
        <li key={p.key}>
          <button type="button" data-pass={p.key} aria-current={open?.key === p.key || undefined} onClick={() => setOpen(p)}
            className={cx('flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left hover:bg-tint', open?.key === p.key && 'bg-tint')}>
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium text-ink">{p.who}</span>
              <span className={cx('block text-[13px]', p.note ? 'text-amber' : 'text-soft')}>{p.where}</span>
            </span>
            <span className="text-sm whitespace-nowrap text-soft tabular-nums">{p.when}</span>
          </button>
        </li>
      ))}</ul>
    </section>
  ));
}
