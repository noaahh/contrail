import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cx } from '../ui/bits.jsx';

// Asks again `ms` after each answer, while the tab is in front. { data, error, at }: the last good answer
// and when it came (this device's clock); error is null once it answers again.
export function usePoll(load, ms) {
  const [state, set] = useState({ data: null, error: null, at: 0 });
  useEffect(() => {
    let live = true, timer = 0;
    const ask = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      load().then((data) => live && set({ data, error: null, at: Date.now() }), (e) => live && set((s) => ({ ...s, error: e.message })))
        .finally(() => { if (live) { clearTimeout(timer); timer = setTimeout(ask, ms); } });
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { live = false; clearTimeout(timer); document.removeEventListener('visibilitychange', ask); };
  }, [load, ms]);
  return state;
}

// The server's clock now, moved on from its last answer.
export function useServerNow({ data, at }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  return data ? data.now + Math.max(0, Date.now() - at) : null;
}

export function useWidth() {
  const ref = useRef(null), [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

// A source by its colour, always next to its name: your antenna amber, everybody else's blue.
export const colorOf = (s) => (s.own ? 'var(--yours)' : 'var(--theirs)');
export const Mark = ({ source, className }) => <span aria-hidden="true" className={cx('inline-block size-2.5 shrink-0 rounded-[3px]', className)} style={{ background: colorOf(source) }} />;

export function Choice({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-tint p-0.5">
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}
          className="min-h-8 rounded-md px-3 text-[13px] text-soft hover:text-ink aria-pressed:bg-tint aria-pressed:text-ink">{o.name}</button>
      ))}
    </div>
  );
}
export function Pick({ label, options, value, onChange }) {
  return (
    <label className="flex items-center gap-2 text-[13px] text-soft">{label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="min-h-9 rounded-lg border border-line bg-[var(--sheet)] px-2.5 text-[13px] text-ink">
        {options.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}
      </select>
    </label>
  );
}

export const Heading = ({ children, note }) => (
  <div className="flex flex-wrap items-baseline gap-x-3"><h2 className="text-[15px] font-semibold text-ink">{children}</h2>{note && <p className="text-[13px] text-soft">{note}</p>}</div>
);

// In place of a page or a chart that has nothing to show: what is missing, and what would fill it.
export const Nothing = ({ title, children }) => (
  <div className="m-auto max-w-[52ch] py-16 text-center">
    <h2 className="text-xl font-semibold text-ink">{title}</h2>
    <p className="mt-2 text-[15px] leading-relaxed text-soft">{children}</p>
  </div>
);
export const NoReceiver = () => (
  <Nothing title="This needs a receiver of your own">
    A public network only hands out finished positions. How well an antenna hears can only be said by the antenna. Add a source of the kind “readsb” to config.json, or run the made-up one described under “Without a receiver” in the README.
  </Nothing>
);
export const Asking = ({ error }) => (error
  ? <Nothing title="The server is not answering">Asking again every few seconds. The last answer was: {error}</Nothing>
  : <p role="status" className="m-auto py-16 text-sm text-soft">Asking the server…</p>);
