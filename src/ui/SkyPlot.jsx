import { mostlyFrom, skyXY } from '../../core/tonight.js';

const R = 100; // the horizon, in SVG units; rings at 30° and 60° up
const LABELS = [['N', 0], ['E', 90], ['S', 180], ['W', 270]];

// Where the recorded passes came closest, as dots on a round map of the sky: straight up in the
// middle, the horizon at the edge. Only the observed closest points, nothing drawn in between.
// rows: timeline().passed; openKey: the pass shown in detail; onPick(row): a dot was clicked
// (the list below is the way in for keyboards and screen readers).
export function SkyPlot({ rows, openKey, onPick, fromHome }) {
  const from = mostlyFrom(rows.map((r) => r.pass));
  const n = rows.length, spotted = rows.filter((r) => r.sighted).length;
  const label = n
    ? `Sky map of ${n} pass${n === 1 ? '' : 'es'}${from ? `, most of them closest to the ${from}` : ''}. ${spotted ? `${spotted} you spotted.` : 'None you spotted.'}`
    : 'Sky map with no passes.';
  // Oldest first so the newest sit on top, the open one last of all.
  const dots = [...rows].reverse().sort((a, b) => (a.key === openKey) - (b.key === openKey));
  return (
    <figure className="flex flex-col items-center gap-2">
      <svg viewBox="-114 -114 228 228" className="w-full max-w-[240px]" role="img" aria-label={label}>
        <g fill="none" stroke="rgb(255 255 255 / 0.22)">
          {[R, (R * 2) / 3, R / 3].map((r) => <circle key={r} r={r} />)}
          <path d={`M0 ${-R}V${R}M${-R} 0H${R}`} stroke="rgb(255 255 255 / 0.1)" />
        </g>
        {LABELS.map(([t, b]) => { const p = skyXY(b, -8, R); return <text key={t} x={p.x} y={p.y} dy="0.35em" textAnchor="middle" fontSize="10" fill="var(--soft)">{t}</text>; })}
        {dots.map((r) => {
          const p = skyXY(r.pass.bearing, r.pass.elev, R), open = r.key === openKey;
          return (
            <g key={r.key} onClick={() => onPick(r)} className="cursor-pointer">
              <circle cx={p.x} cy={p.y} r="9" fill="transparent" />
              {open && <circle cx={p.x} cy={p.y} r="8" fill="none" stroke="var(--amber)" strokeWidth="1.5" />}
              <circle cx={p.x} cy={p.y} r={open ? 4.5 : 3} fill={r.sighted ? 'var(--amber)' : 'rgb(255 255 255 / 0.85)'} />
            </g>
          );
        })}
      </svg>
      <figcaption className="text-center text-[13px] leading-relaxed text-soft">
        Each dot is where a plane came closest {fromHome ? 'to home' : 'to you'}. The middle is straight up and the edge is the horizon. Amber dots are planes you spotted.
      </figcaption>
    </figure>
  );
}
