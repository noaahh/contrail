import { useEffect, useMemo, useState } from 'react';
import { actions, store } from '../store.js';
import { readHistory } from '../api.js';
import { timeline, todayLine } from '../tonight.js';
import { conditionsSummary } from '../conditions.js';
import { sunTimes, twilightLine } from '../sun.js';
import { skyNow } from '../clock.js';
import { stats, useStore } from './hooks.js';
import { Eyebrow, cx } from './bits.jsx';
import { Panel } from './Panel.jsx';

const HOURS = 12; // how far back "passed over you" goes

// Passes the server recorded over home, refreshed every minute while shown. Away from home
// there are none to show: the server records only there.
function useHistory(away) {
  const [h, setH] = useState(null);
  useEffect(() => {
    if (away) return setH({ away: true, passes: [] });
    setH(null);
    const load = () => readHistory(40, Date.now() - HOURS * 3600000).then(setH, (e) => { console.warn('history unavailable', e); setH((x) => x ?? { failed: true, passes: [] }); });
    load();
    const id = setInterval(load, 60000);
    return () => clearInterval(id);
  }, [away]);
  return h;
}

export function TonightPanel({ log, wide }) {
  return <Panel title="Tonight" wide={wide}><Timeline log={log} /></Panel>;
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

// Coming up, now, passed over you: one list. Used by the drawer and the phone sheet.
export function Timeline({ log }) {
  const passes = useStore((s) => s.passes), summary = useStore((s) => conditionsSummary(s.airports));
  const sunLine = useTwilight();
  const atHome = useStore((s) => s.where?.atHome ?? true), away = useStore((s) => !!s.where?.away);
  const history = useHistory(away), st = stats.use();
  const t = useMemo(() => timeline({ passes, history: history?.passes ?? [], seen: log.seen, stats: st }), [passes, history, log.seen, st]);
  const today = !away && todayLine(st, history?.today);
  const pick = (hex) => { actions.select?.(hex, { look: true }); if (!matchMedia('(min-width: 768px)').matches) store.set({ panel: null }); };
  return (
    <div className="flex flex-col gap-4 pt-1">
      {(summary || sunLine) && <p className="text-sm leading-relaxed text-soft">{[summary, sunLine].filter(Boolean).join(' ')}</p>}
      <Eyebrow accent>Coming up</Eyebrow>
      {t.coming.length
        ? <ul className="flex flex-col gap-1">{t.coming.map((p) => (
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
      <div className="flex items-center gap-2.5 text-xs font-medium tracking-[0.1em] uppercase" role="separator">
        <span className="h-px flex-1 bg-line" />Now {hhmm(skyNow())}<span className="h-px flex-1 bg-line" />
      </div>
      <Eyebrow>{atHome ? 'Passed over you' : 'Passed over home'}</Eyebrow>
      <Passed rows={t.passed} history={history} />
      {today && <p className="mt-2 text-[13px] text-soft">{today}</p>}
    </div>
  );
}

function Passed({ rows, history }) {
  const present = useStore((s) => s.sky.map((x) => x.hex).join(' '));
  if (!history) return <p className="text-sm text-soft">Looking back…</p>;
  if (history.away) return <p className="text-sm text-soft">Passes are recorded over home, so none are listed while you are away.</p>;
  if (history.failed) return <p className="text-sm text-soft">The pass history is not available right now.</p>;
  if (!rows.length) return <p className="text-sm text-soft">Nothing has passed over you in the last {HOURS} hours. The server records every pass while it runs.</p>;
  return (
    <ul className="flex flex-col gap-1">{rows.map((p) => {
      const inner = (
        <>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-medium text-ink">{p.who}</span>
            <span className={cx('block text-[13px]', p.note === 'rare here' || p.note === 'first time seen' ? 'text-amber' : 'text-soft')}>{p.where}</span>
          </span>
          <span className="text-sm whitespace-nowrap text-soft tabular-nums">{p.when}</span>
        </>
      );
      const cls = 'flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left';
      return (
        <li key={p.key}>
          {present.includes(p.hex)
            ? <button type="button" className={cx(cls, 'hover:bg-tint')} onClick={() => actions.select?.(p.hex, { look: true })}>{inner}</button>
            : <div className={cls}>{inner}</div>}
        </li>
      );
    })}</ul>
  );
}
