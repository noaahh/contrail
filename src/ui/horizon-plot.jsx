// The horizon unrolled, north to north, as you would see it turning round once: shared by the strip under the
// map and the Station's Reception. The rows get taller in degrees further up, since most planes stand low.
import { elShare } from '../../core/reception.js';
import { POINTS } from '../../core/words.js';

// left: px kept free for the heights, width: of the whole plot, height: without the compass points.
export const plotOf = ({ left, width, height }) => {
  const w = Math.max(0, width - left);
  return { left, w, height, x: (az) => left + (az / 360) * w, y: (el) => height * (1 - elShare(el)) };
};
// skyline: deg for each degree round (core/horizon.js skylineRound).
export const ridgePath = ({ x, y }, skyline) => `M${x(0)} ${y(skyline[0]).toFixed(1)}${skyline.map((el, i) => `L${x(i + 0.5).toFixed(1)} ${y(el).toFixed(1)}`).join('')}L${x(360)} ${y(skyline[0]).toFixed(1)}`;

export function PlotAxes({ plot, heights }) {
  const { left, x, y, height } = plot;
  return (
    <>
      {heights.map((el) => <text key={el} x={left - 6} y={y(el)} dy={el === 90 ? '0.8em' : '0.35em'} textAnchor="end" fontSize="11" fill="var(--soft)">{el}°</text>)}
      {[...POINTS, 'N'].map((p, i) => <text key={i} x={x(i * 45)} y={height + 16} textAnchor={i === 0 ? 'start' : i === 8 ? 'end' : 'middle'} fontSize="11" fill="var(--soft)">{p}</text>)}
    </>
  );
}
