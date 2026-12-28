import { memo, useMemo } from 'react';
import { actions, store } from '../store.js';
import { unrolled } from '../../core/in-sight.js';
import { compass } from '../../core/words.js';
import { useStore, useWidth } from './hooks.js';
import { PlotAxes, plotOf, ridgePath } from './horizon-plot.jsx';
import { cx } from './bits.jsx';

export const STRIP_H = 158; // px, with its line of words
const H = 96, LEFT = 34, REACH = 16;

// Under the map: the horizon once round with the planes of this moment, the ones behind a hill hollow as on the
// map, and the chosen one's way across. The plane under the mouse is marked in both.
export function HorizonStrip({ className, style }) {
  const covered = useStore((s) => !!s.flown || !!s.heard); // then the lines are not on the map
  const [ref, width] = useWidth();
  const skyline = useStore((s) => s.skyline), horizon = useStore((s) => s.horizon), around = useStore((s) => s.around);
  const selected = useStore((s) => s.selectedHex), pointed = useStore((s) => s.pointed), ahead = useStore((s) => s.ahead);
  const plot = useMemo(() => plotOf({ left: LEFT, width, height: H }), [width]), { x, y } = plot;
  const near = (e) => {
    const r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    let best = null, d0 = REACH;
    for (const p of around) { const d = Math.hypot(x(p.az) - px, y(p.el) - py); if (d < d0) { best = p.hex; d0 = d; } }
    return best;
  };
  const named = around.find((p) => p.hex === (pointed ?? selected)), up = around.filter((p) => !p.hidden).length;
  return (
    <section aria-label="Your horizon" style={{ height: STRIP_H, ...style }} className={cx('glass rounded-2xl px-4 pt-2.5 pb-1.5', className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-6 text-[13px] whitespace-nowrap text-soft">
        <p className="truncate">{named
          ? <><span className="text-ink">{named.name}</span>, {compass(named.az)}, {named.hidden ? 'behind the hills' : `${Math.round(named.el)}° up`}</>
          : horizon === 'loading' ? 'Working out your hills.'
          : !skyline ? 'The hills did not load, so the horizon is flat for now.'
          : `${up} of ${around.length} planes are above your hills.`}</p>
        <p className="flex items-center gap-x-4 max-[960px]:hidden">
          <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full bg-ink" />In sight</span>
          <span className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full border border-soft" />Behind the hills</span>
          {skyline && !covered && <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-4 bg-[#8cafeb]" />Inside it, planes at that height are in sight</span>}
        </p>
      </div>
      <div ref={ref}>
        {width > 0 && (
          <svg width={width} height={H + 22} role="img" aria-label={`Your horizon from north to north, with ${up} planes above the hills and ${around.length - up} behind them.`}
            className={cx('block', pointed && 'cursor-pointer')}
            onPointerMove={(e) => store.set({ pointed: near(e) })} onPointerLeave={() => store.set({ pointed: null })}
            onClick={(e) => { const hex = near(e); if (hex) actions.select?.(hex, { look: true }); else actions.deselect?.(); }}>
            <Hills plot={plot} skyline={skyline} />
            {ahead && <Way plot={plot} ahead={ahead} />}
            {around.map((p) => {
              const on = p.hex === selected, ink = on ? 'var(--color-amber)' : p.hidden ? 'var(--soft)' : 'var(--ink)';
              return (
                <g key={p.hex} transform={`translate(${x(p.az).toFixed(1)} ${y(p.el).toFixed(1)})`}>
                  {(on || p.hex === pointed) && <circle r="8" fill="none" stroke={ink} strokeWidth="1.5" />}
                  <circle r={on ? 4 : 3} fill={p.hidden ? 'none' : ink} stroke={ink} strokeWidth={p.hidden ? 1.25 : 0} />
                </g>
              );
            })}
            <PlotAxes plot={plot} heights={[5, 20, 45]} />
          </svg>
        )}
      </div>
    </section>
  );
}

const Hills = memo(function Hills({ plot, skyline }) {
  const { left, x, y } = plot;
  if (!skyline) return <line x1={left} x2={x(360)} y1={y(0)} y2={y(0)} stroke="var(--ink)" strokeOpacity="0.85" />;
  const ridge = ridgePath(plot, skyline);
  return <><path d={`${ridge}V${H}H${left}Z`} fill="var(--ink)" fillOpacity="0.14" /><path d={ridge} fill="none" stroke="var(--ink)" strokeWidth="1.2" strokeOpacity="0.85" /></>;
});

// Dotted all the way, and a line where it can be seen well.
function Way({ plot, ahead }) {
  const { x, y } = plot, { way, window: w } = ahead;
  const path = (points) => unrolled(points).map((run) => run.map((p, i) => `${i ? 'L' : 'M'}${x(p.az).toFixed(1)} ${y(p.el).toFixed(1)}`).join('')).join('');
  return (
    <g fill="none" stroke="var(--color-amber)" strokeLinecap="round">
      <path d={path(way)} strokeWidth="1.25" strokeDasharray="1 4" />
      {w && <path d={path(way.filter((p) => p.t >= w.start && p.t <= w.end))} strokeWidth="2.5" />}
    </g>
  );
}
