import { useEffect, useState } from 'react';
import { Crosshair, MapPin, Navigation } from 'lucide-react';
import { homeAlert } from '../home-alert.js';
import { actions, setSetting, store } from '../store.js';
import { GOOD_ACCURACY_M, fromHomeText, locate, parseCoords } from '../place.js';
import { useStore } from './hooks.js';
import { Button, cx } from './bits.jsx';

const round = (v) => Math.round(v * 1e5) / 1e5;

// Eye heights to pick from: the ground, then about 3 m a floor plus your own 1.7.
const HEIGHTS = [[1.7, 'On the ground'], [4.5, 'First floor'], [7.5, 'Second floor'], [10.5, 'Third floor'], [13.5, 'Fourth floor'],
  [16.5, 'Fifth floor'], [22.5, 'Seventh floor'], [31.5, 'Tenth floor']];

// The menu's "Where you stand": home, this device's own position, or a place on the map or typed.
export function WhereYouStand() {
  const s = useStore((x) => x.settings), where = useStore((x) => x.where);
  const [note, setNote] = useState(null), [busy, setBusy] = useState(false), [approx, setApprox] = useState(null), [typed, setTyped] = useState('');
  const kind = s.place?.kind ?? 'home';

  const useDevice = async () => {
    setNote(null); setApprox(null); setBusy(true);
    try {
      const fix = await locate();
      if (fix.accuracy > GOOD_ACCURACY_M) setApprox(fix);
      else setSetting('place', { kind: 'device', lat: round(fix.lat), lon: round(fix.lon), accuracy: fix.accuracy, at: Date.now() });
    } catch (e) {
      setNote(e.message);
    } finally {
      setBusy(false);
    }
  };
  const pick = () => {
    store.set({ panel: null, menuSection: null, picking: true });
    actions.setMode?.('overview');
  };
  const goTyped = (e) => {
    e.preventDefault();
    const p = parseCoords(typed);
    if (!p) return setNote('Those are not coordinates. Try "47.3779, 8.5403", or paste a map link.');
    setNote(null); setTyped('');
    setSetting('place', { kind: 'picked', lat: round(p.lat), lon: round(p.lon) });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15px] leading-relaxed">{summary(kind, where)}</p>
      <div role="radiogroup" aria-label="Where you stand" className="grid grid-cols-3 gap-1.5">
        <Choice on={kind === 'home'} onClick={() => { setNote(null); setApprox(null); setSetting('place', null); }}>Home</Choice>
        <Choice on={kind === 'device'} onClick={useDevice} disabled={busy}><Navigation aria-hidden="true" className="size-3.5" />{busy ? 'Finding…' : 'Here'}</Choice>
        <Choice on={kind === 'picked'} onClick={pick}><MapPin aria-hidden="true" className="size-3.5" />On the map</Choice>
      </div>
      {approx && (
        <div className="rounded-xl bg-tint p-3 text-[13px] text-soft">
          This browser only knows roughly where it is, to about {approx.accuracy < 1000 ? `${approx.accuracy} m` : `${(approx.accuracy / 1000).toFixed(1)} km`}.
          A laptop guesses from Wi-Fi or its connection. Choose the place on the map, or use it anyway.
          <div className="mt-2 flex gap-2">
            <Button variant="outline" className="min-h-9" onClick={pick}>On the map</Button>
            <Button variant="plain" className="min-h-9" onClick={() => { setSetting('place', { kind: 'device', lat: round(approx.lat), lon: round(approx.lon), accuracy: approx.accuracy, at: Date.now() }); setApprox(null); }}>Use it anyway</Button>
          </div>
        </div>
      )}
      <form onSubmit={goTyped} className="flex gap-2">
        <input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="decimal" placeholder="Or paste coordinates or a map link"
          aria-label="Coordinates or a map link" className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-tint px-3 text-sm text-ink placeholder:text-soft" />
        <Button type="submit" variant="outline" disabled={!typed.trim()}>Go</Button>
      </form>
      {note && <p className="text-[13px] text-amber">{note}</p>}
      <label className="flex min-h-11 items-center justify-between gap-4 py-1">
        <span><span className="block text-[15px]">Your eye height</span><span className="block text-[13px] text-soft">Higher up, you see over more of the hills.</span></span>
        <select value={s.eyeHeightM ?? ''} onChange={(e) => setSetting('eyeHeightM', e.target.value === '' ? null : +e.target.value)}
          className="min-h-11 rounded-xl border border-line bg-tint px-3 text-sm text-ink">
          <option value="" className="bg-[#0b111c]">As set up</option>
          {HEIGHTS.map(([v, label]) => <option key={v} value={v} className="bg-[#0b111c]">{label}</option>)}
        </select>
      </label>
    </div>
  );
}

function summary(kind, where) {
  if (!where || where.atHome) return kind === 'home' ? 'At home, where the app is set up.' : 'At home: this device is right where the app is set up.';
  const how = kind === 'device' ? 'This device follows where it is, each time you open the app.' : 'Picked by hand.';
  if (!where.away) return `${cap(fromHomeText(where.dist))}. ${how} The planes come from home's watch, which reaches this far.`;
  return `${cap(fromHomeText(where.dist))}. ${how} The server watches the sky here while you look. Passes over home are kept as always, nothing is recorded here.`;
}
const cap = (t) => t[0].toUpperCase() + t.slice(1);

function Choice({ on, children, ...rest }) {
  return (
    <button type="button" role="radio" aria-checked={on} {...rest}
      className={cx('inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-2 text-sm transition-colors disabled:opacity-60',
        on ? 'border-amber text-amber' : 'border-line text-ink hover:bg-tint')}>
      {children}
    </button>
  );
}

// Choosing a place on the map: a pin in the middle of what is visible, the map moves under it.
export function PickPlace() {
  const picking = useStore((s) => s.picking), mode = useStore((s) => s.mode), insets = useStore((s) => s.insets);
  // Back to the sky some other way ("Back to your view"): no longer choosing.
  const forAlert = () => store.get().alert?.state === 'picking'; // only to look into an alert from there
  useEffect(() => { if (picking && mode !== 'overview') { store.set({ picking: false }); if (forAlert()) homeAlert.notPicked(); } }, [picking, mode]);
  if (!picking || mode !== 'overview') return null;
  const done = () => {
    const c = actions.mapCentre?.();
    store.set({ picking: false });
    if (forAlert()) { actions.setMode?.('home'); return c ? homeAlert.picked(c) : homeAlert.notPicked(); }
    if (c) setSetting('place', { kind: 'picked', lat: round(c.lat), lon: round(c.lon) }); // the scene starts again there, in the sky
    else actions.setMode?.('home');
  };
  const cancel = () => { store.set({ picking: false }); if (forAlert()) homeAlert.notPicked(); actions.setMode?.('home'); };
  return (
    <>
      <div aria-hidden="true" className="absolute inset-x-0 flex items-center justify-center" style={{ top: insets.top ?? 0, bottom: insets.bottom ?? 0 }}>
        <Crosshair className="size-9 text-amber drop-shadow-[0_1px_3px_rgb(0_0_0/0.6)]" strokeWidth={1.5} />
      </div>
      <div data-interactive className="glass safe-top absolute top-3 left-1/2 flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2 rounded-2xl p-3.5 md:top-6">
        <p className="text-sm">Move the map until the cross is where you stand.</p>
        <div className="flex justify-end gap-2">
          <Button variant="plain" onClick={cancel}>Cancel</Button>
          <Button variant="amber" onClick={done}>Stand here</Button>
        </div>
      </div>
    </>
  );
}
