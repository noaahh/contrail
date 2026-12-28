import { useEffect, useRef } from 'react';
import { store, actions } from '../store.js';
import { discPoint, discWedge } from '../../core/view.js';

const RANGE_M = 40000; // the disc's edge; rings at a third and two thirds

// A small top-down disc: you in the centre, your view as a wedge, aircraft as dots, the selected
// plane and the next pass in amber. Drawn on a canvas straight from the store when its data
// changes, so dragging the view does not re-render React. Tapping it opens the full map.
export function RadarDisc({ size }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current, ctx = canvas.getContext('2d');
    let last = {};
    function draw() {
      const s = store.get(), now = { sky: s.sky, view: s.view, sel: s.selectedHex, next: s.passes[0]?.hex };
      if (now.sky === last.sky && now.view === last.view && now.sel === last.sel && now.next === last.next) return;
      last = now;
      const dpr = devicePixelRatio, px = Math.round(size * dpr);
      if (canvas.width !== px) canvas.width = canvas.height = px;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const r = size / 2, edge = r - 6;
      ctx.clearRect(0, 0, size, size);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      for (const k of [1 / 3, 2 / 3]) { ctx.beginPath(); ctx.arc(r, r, edge * k, 0, 2 * Math.PI); ctx.stroke(); }
      if (now.view) {
        const [a, b] = discWedge(now.view.heading, now.view.fov);
        ctx.fillStyle = 'rgba(255,196,107,0.26)';
        ctx.beginPath(); ctx.moveTo(r, r); ctx.arc(r, r, edge, a, b); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(243,245,249,0.85)';
      ctx.font = `500 ${size > 120 ? 10 : 9}px "Inter Variable", system-ui`;
      ctx.textAlign = 'center';
      ctx.fillText('N', r, size > 120 ? 12 : 10);
      const dot = (x, y, rad, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, rad, 0, 2 * Math.PI); ctx.fill(); };
      let hi = [];
      for (const p of now.sky) {
        const at = discPoint(p.b, p.d, RANGE_M, edge);
        if (!at) continue;
        if (p.hex === now.sel || p.hex === now.next) hi.push([p, at]);
        else dot(at.x + r - edge, at.y + r - edge, size > 120 ? 2.5 : 2, 'rgba(255,255,255,0.9)');
      }
      for (const [p, at] of hi) dot(at.x + r - edge, at.y + r - edge, p.hex === now.sel ? 5 : 3.5, '#ffc46b');
      dot(r, r, 3.5, '#ffc46b');
    }
    draw();
    const unsub = store.subscribe(draw);
    // Where the disc is, for the compass along the horizon to keep clear of.
    const place = () => {
      const r = canvas.parentElement.getBoundingClientRect();
      const rect = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      const was = store.get().discRect;
      if (!was || was.x !== rect.x || was.y !== rect.y || was.w !== rect.w || was.h !== rect.h) store.set({ discRect: rect });
    };
    const ro = new ResizeObserver(place);
    ro.observe(canvas.parentElement);
    ro.observe(document.body);
    place();
    return () => { unsub(); ro.disconnect(); store.set({ discRect: null }); };
  }, [size]);
  return (
    <button type="button" aria-label="Open the map" onClick={() => actions.setMode?.('overview')}
      className="glass grid place-items-center rounded-full border border-line p-0 transition-transform hover:scale-[1.03]"
      style={{ width: size, height: size }}>
      <canvas ref={ref} aria-hidden="true" style={{ width: size, height: size }} />
    </button>
  );
}
