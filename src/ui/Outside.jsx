import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Compass } from 'lucide-react';
import { setSetting, store } from '../store.js';
import { askCompass, compassPossible, guide, watchCompass } from '../orientation.js';
import { countdown, height, inTime, nextTitle } from '../words.js';
import { useStore } from './hooks.js';
import { Button, cx } from './bits.jsx';
import { Switch } from './Menu.jsx';

const close = () => store.set({ panel: null });
const canAsk = () => typeof window.DeviceOrientationEvent?.requestPermission === 'function';

// Where the phone points, to the degree, with the calibration offset. 'off' until the compass
// answers; iOS needs a tap to ask, elsewhere it starts at once.
function useCompass() {
  const offset = useStore((s) => s.settings.headingOffset);
  const [device, setDevice] = useState(null), [state, setState] = useState(compassPossible() ? (canAsk() ? 'ask' : 'on') : 'none');
  useEffect(() => {
    if (state !== 'on') return;
    let last = '';
    return watchCompass((o) => {
      const d = { heading: Math.round(o.heading + offset), pitch: Math.round(o.pitch) }, key = `${d.heading} ${d.pitch}`;
      if (key !== last) { last = key; setDevice(d); }
    });
  }, [state, offset]);
  const ask = async () => setState((await askCompass()) ? 'on' : 'denied');
  return { device, state, ask };
}

// Keep the screen on while standing outside, where the API exists.
function useWakeLock() {
  useEffect(() => {
    let lock = null, gone = false;
    const take = () => navigator.wakeLock?.request('screen').then((l) => { if (gone) l.release(); else lock = l; }, () => {});
    const back = () => { if (!document.hidden) take(); };
    take();
    document.addEventListener('visibilitychange', back);
    return () => { gone = true; document.removeEventListener('visibilitychange', back); lock?.release().catch(() => {}); };
  }, []);
}

// Outside: one plane at a time, in big type, for a phone on the balcony. With the compass it says
// which way to turn from where the phone points; without, it gives the direction in words.
export function Outside({ log }) {
  useWakeLock();
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const { device, state, ask } = useCompass();
  const passes = useStore((s) => s.passes), selected = useStore((s) => s.selected);
  const buzz = useStore((s) => s.settings.buzz);
  const [skip, setSkip] = useState(0);
  // The selected plane first (you opened it on purpose), then the passes in order.
  const list = [
    ...(selected && !passes.some((p) => p.hex === selected.hex) ? [{
      ...selected, from: selected.now.bearing, nowElev: selected.now.elevation, t: selected.closest?.t ?? null, elevation: selected.closest?.elevation,
    }] : []),
    ...passes,
  ];
  const target = list[Math.min(skip, list.length - 1)], then = list[Math.min(skip, list.length - 1) + 1];
  useBuzz(buzz, target);
  const g = target && guide(state === 'on' ? device : null, target.from, target.nowElev);
  const spotted = target && log.seen.has(target.hex);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Outside" className="outside safe-top safe-bottom fixed inset-0 z-30 flex flex-col gap-4 overflow-y-auto px-5 pt-5 pb-6">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium tracking-[0.1em] text-amber uppercase">Outside</span>
        <button type="button" autoFocus onClick={close} className="min-h-11 rounded-full border border-line px-4 text-sm">Back inside</button>
      </div>
      {!target
        ? <div className="my-auto text-center">
          <h1 className="text-[30px] font-semibold">Nothing coming over you</h1>
          <p className="mt-3 text-[17px] text-soft">Stay a while. The next plane shows up here by itself.</p>
        </div>
        : <>
          <div aria-live="polite">
            <h1 className="text-[34px] leading-tight font-semibold">{target.name}</h1>
            <p className="mt-1.5 text-[17px] text-soft">{[target.dest && `To ${target.dest}`, target.elevation != null && `passes ${height(target.elevation)}`].filter(Boolean).join(', ')}</p>
          </div>
          <Dial g={g} device={state === 'on' ? device : null} target={target} />
          <div className="grid grid-cols-2 gap-3">
            {[g.turn, g.look].map((x) => (
              <div key={x.label} className={cx('rounded-[14px] bg-tint px-4 py-3.5', g.found && 'ring-2 ring-amber')}>
                <div className="text-[13px] text-soft">{x.label}</div>
                <div className="font-heading text-[30px] leading-tight font-semibold text-amber">{x.value}</div>
                {x.detail && <div className="text-[13px] text-soft">{x.detail}</div>}
              </div>
            ))}
          </div>
          <CompassNote state={state} ask={ask} />
          {target.t != null && (
            <div className="flex items-center justify-between rounded-[14px] bg-tint px-4 py-3.5">
              <span className="text-base text-soft">{inTime(Math.max(0, target.t)) === 'now' ? 'Closest to you' : 'Closest to you in'}</span>
              <span className="font-heading text-[30px] font-semibold tabular-nums">{countdown(Math.max(0, target.t))}</span>
            </div>
          )}
          <Button variant="amber" className="min-h-14 rounded-[14px] text-[17px]" aria-pressed={!!spotted} onClick={() => log.toggle(target)}>
            {spotted && <Check aria-hidden="true" className="size-5" />}{spotted ? 'Spotted' : 'Spotted it'}
          </Button>
          <div className="flex items-center justify-between gap-3 text-[15px] text-soft">
            <span className="min-w-0 truncate">{then ? `Then: ${then.t != null ? nextTitle(then) : then.name}` : 'Nothing else coming yet'}</span>
            {then && <button type="button" onClick={() => setSkip(skip + 1)} className="min-h-11 shrink-0 text-white underline">Skip to it</button>}
            {!then && skip > 0 && <button type="button" onClick={() => setSkip(0)} className="min-h-11 shrink-0 text-white underline">Back to the first</button>}
          </div>
        </>}
      {'vibrate' in navigator && (
        <div className="mt-auto border-t border-line pt-2">
          <Switch label="Buzz a minute before" hint="The phone vibrates when the plane is about a minute out." checked={buzz} onChange={(v) => setSetting('buzz', v)} />
        </div>
      )}
    </div>,
    document.body,
  );
}

function CompassNote({ state, ask }) {
  if (state === 'on') return null;
  if (state === 'ask') return <Button variant="outline" onClick={ask}><Compass aria-hidden="true" className="size-4" />Use the phone's compass</Button>;
  return (
    <p className="text-sm text-soft">
      {state === 'denied' ? 'The compass was not allowed, so these are directions from north.'
        : 'No compass here (it needs a phone and HTTPS), so these are directions from north.'}
    </p>
  );
}

// The sky seen from below: the horizon at the rim, overhead in the middle. With the compass the top
// is where the phone points; without, north.
function Dial({ g, device, target }) {
  const angle = (device ? g.turn.deg : target.from) * Math.PI / 180;
  const k = Math.max(0, Math.min(1, (90 - target.nowElev) / 90)) * 132;
  const x = 150 + Math.sin(angle) * k, y = 150 - Math.cos(angle) * k;
  const label = device ? `${g.turn.value}, ${g.look.label.toLowerCase()} ${g.look.value}` : `${g.turn.value}, ${g.look.value} up`;
  return (
    <svg role="img" aria-label={label} viewBox="0 0 300 300" className="mx-auto w-full max-w-[300px]">
      <circle cx="150" cy="150" r="138" fill="none" stroke="rgb(255 255 255 / 0.3)" strokeWidth="2" />
      <circle cx="150" cy="150" r="92" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="1.5" />
      <circle cx="150" cy="150" r="46" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="1.5" />
      <path d="M150 150 L150 22" stroke="rgb(255 255 255 / 0.5)" strokeWidth="2" />
      <text x="150" y="16" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="600">{device ? 'Ahead' : 'N'}</text>
      <path d={`M150 150 L${x} ${y}`} stroke="#ffc46b" strokeWidth="5" strokeLinecap="round" />
      <circle cx={x} cy={y} r="13" fill="none" stroke="#ffc46b" strokeWidth="3" />
      <circle cx="150" cy="150" r="6" fill="#fff" />
    </svg>
  );
}

// A short buzz when the target is about a minute from its closest approach (off by default).
function useBuzz(on, target) {
  const done = useRef(new Set());
  useEffect(() => {
    if (!on || !target?.t || target.t > 60 || target.t < 45 || done.current.has(target.hex)) return;
    done.current.add(target.hex);
    navigator.vibrate?.([120, 80, 120]);
  }, [on, target?.hex, target?.t]);
}
