import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Compass } from 'lucide-react';
import { setSetting, store } from '../store.js';
import { askCompass, compassPossible, guide, watchCompass } from '../orientation.js';
import { MOTION, motion, openingCue, pickTarget, timing } from '../../core/outside.js';
import { samePass } from '../../core/alert.js';
import { homeAlert } from '../home-alert.js';
import { landmarkCue } from '../../core/landmarks.js';
import { height, lookFor, nextTitle } from '../../core/words.js';
import { useStore, useWhereabouts } from './hooks.js';
import { Button, Switch, cx } from './bits.jsx';

const close = () => (store.get().alert?.state === 'home' ? homeAlert.done() : store.set({ panel: null }));
const isIphone = /iPhone|iPod/.test(navigator.userAgent);
const canAsk = () => typeof window.DeviceOrientationEvent?.requestPermission === 'function';
const QUIET_MS = 3000; // no compass reading for this long: back to directions from north

// Where the phone points, to the degree, with the calibration offset. iOS needs a tap to ask,
// elsewhere it starts at once. status: 'live' when the reading can be turned by, else why not:
// 'ask', 'denied', 'none' (no compass here), 'quiet' (no recent reading) or 'unsure' (no real
// compass heading, or iOS calls it poor).
function useCompass() {
  const offset = useStore((s) => s.settings.headingOffset);
  const [device, setDevice] = useState(null), [state, setState] = useState(compassPossible() ? (canAsk() ? 'ask' : 'on') : 'none');
  const at = useRef(0);
  useEffect(() => {
    if (state !== 'on') return;
    let last = '';
    return watchCompass((o) => {
      at.current = Date.now();
      const d = { heading: Math.round(o.heading + offset), pitch: Math.round(o.pitch), trusted: o.trusted }, key = `${d.heading} ${d.pitch} ${d.trusted}`;
      if (key !== last) { last = key; setDevice(d); }
    });
  }, [state, offset]);
  const ask = async () => setState((await askCompass()) ? 'on' : 'denied');
  // Outside re-renders every second with the passes, so a compass gone quiet is noticed.
  const status = state !== 'on' ? state : !device || Date.now() - at.current > QUIET_MS ? 'quiet' : device.trusted ? 'live' : 'unsure';
  return { device: status === 'live' ? device : null, status, ask };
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

// Outside: one plane at a time, in big type, for a phone on the balcony. One step to read at a
// glance: with the compass, which way to turn from where the phone points, then how far to look up;
// without, a direction and a height in words. hex: the plane to find (opened on purpose, pinned
// until skipped); without it the plane selected when Outside opens, else the passes in order.
// Opened by an alert (home-alert.js) it stays with that very pass: its opening first, then the plane.
export function Outside({ log, hex }) {
  useWakeLock();
  useWhereabouts();
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const { device, status, ask } = useCompass();
  const alert = useStore((s) => (s.alert?.state === 'home' || s.alert?.state === 'here' ? s.alert : null)), loading = useStore((s) => !s.ready || !s.status);
  const all = useStore((s) => s.passes), any = useStore((s) => s.selected);
  const passes = alert ? all.filter((p) => samePass(alert.pass, p)) : all, selected = !alert || samePass(alert.pass, any) ? any : null;
  const buzz = useStore((s) => s.settings.buzz);
  const [first] = useState(() => hex ?? alert?.pass.hex ?? store.get().selectedHex ?? store.get().featuredHex ?? null);
  const [pick, setPick] = useState({ pin: first, skipped: [] });
  const { target, then, lost } = pickTarget(pick, passes, selected);
  const lastName = useRef(alert?.pass.name ?? null);
  if (target?.pinned) lastName.current = target.name;
  useBuzz(buzz, target);
  const skip = (h) => setPick((p) => ({ pin: then?.hex ?? null, skipped: [...p.skipped, h] }));
  const thenRow = alert ? null : (
    <div className="flex items-center justify-between gap-3 text-[15px] text-soft">
      <span className="min-w-0 truncate">{then ? (then.t != null ? nextTitle(lookFor(then)) : then.name) : 'Nothing else coming yet'}</span>
      {then && (target || lost) && (
        <button type="button" onClick={() => skip(target?.hex ?? pick.pin)} className="min-h-11 shrink-0 text-white underline">
          {target && !target.leaving && !lost ? 'Switch plane' : 'Next plane'}
        </button>
      )}
      {!then && pick.skipped.length > 0 && <button type="button" onClick={() => setPick({ pin: first, skipped: [] })} className="min-h-11 shrink-0 text-white underline">Back to the first</button>}
    </div>
  );
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Outside" className="outside fixed inset-0 z-30 flex flex-col gap-3 overflow-y-auto px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium tracking-[0.1em] text-amber uppercase">Outside</span>
        <button type="button" autoFocus onClick={close} className="min-h-11 rounded-full border border-line px-4 text-sm">Back inside</button>
      </div>
      {lost && alert && loading
        ? <p role="status" className="my-auto text-center text-[17px] text-soft">Checking the sky…</p>
        : lost
        ? <>
          <div className="my-auto text-center" aria-live="polite">
            <h1 className="text-[30px] leading-tight font-semibold">Lost track of {lastName.current ?? 'that plane'}</h1>
            <p className="mt-3 text-[17px] text-soft">No fresh position from it, so it may be behind a hill or out of range. It comes back here if it shows up again.</p>
          </div>
          {thenRow}
        </>
        : !target
          ? <div className="my-auto text-center">
            <h1 className="text-[30px] font-semibold">Nothing coming over you</h1>
            <p className="mt-3 text-[17px] text-soft">Stay a while. The next plane shows up here by itself.</p>
          </div>
          : <Guide target={target} device={device} status={status} ask={ask} log={log} thenRow={thenRow} alertId={alert?.id} />}
      {'vibrate' in navigator && (
        <div className="mt-auto border-t border-line pt-2">
          <Switch label="Buzz a minute before" hint="The phone vibrates when the plane is about a minute out." checked={buzz} onChange={(v) => setSetting('buzz', v)} />
        </div>
      )}
    </div>,
    document.body,
  );
}

function Guide({ target: plane, device, status, ask, log, thenRow, alertId }) {
  // Alerted before it is in sight: where it will come into sight, not where it is behind the hills.
  const opening = alertId && !plane.turning ? openingCue(plane.window) : null;
  const target = opening ? { ...plane, from: plane.window.startBearing, nowElev: plane.window.startElevation } : plane;
  const g = guide(device, target.from, target.nowElev);
  if (opening && g.found) g.action = 'Watch here';
  const m = opening ? null : motion(target), when = timing(target);
  const spotted = !!log.spotted(target);
  const cue = useStore((s) => s.where?.atHome && landmarkCue(s.settings.landmarks, target.from, target.nowElev));
  const detail = [g.detail, !opening && target.now?.hidden && 'Hidden from here right now'].filter(Boolean).join('. ');
  return (
    <>
      <div>
        <h1 className="text-[26px] leading-tight font-semibold">{target.name}</h1>
        <p className="mt-1 text-[16px] text-soft">{[target.dest && `To ${target.dest}`, target.elevation != null && !target.leaving && `passes ${height(lookFor(target).elevation)}`].filter(Boolean).join(', ')}</p>
      </div>
      {opening && <p className="text-[17px] leading-snug">{opening}</p>}
      <p className="sr-only" aria-live="polite">{`${target.name}. ${g.action}${m ? `, ${MOTION[m]}` : ''}`}</p>
      <div className={cx('rounded-[18px] bg-tint px-5 py-4', g.found && 'ring-2 ring-amber')}>
        <p className="font-heading text-[44px] leading-[1.05] font-semibold text-amber">
          {g.action}{g.amount && <span className="tabular-nums"> {g.amount}</span>}
        </p>
        {cue && <p className="mt-1.5 text-xl">{cue}</p>}
        {g.then && <p className="mt-1.5 text-[20px]">{g.then}</p>}
        {m && <p className={cx('mt-1.5', g.found ? 'text-[20px]' : 'text-[17px] text-soft')}>It is {MOTION[m]}</p>}
        {detail && <p className="mt-1.5 text-[14px] text-soft">{detail}</p>}
      </div>
      <Dial g={g} device={device} target={target} />
      {when && (
        <div className="rounded-[14px] bg-tint px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-base text-soft">{when.label}</span>
            {when.value && <span className="font-heading text-[30px] font-semibold tabular-nums">{when.value}</span>}
          </div>
          {when.note && <p className="mt-1 text-[13px] text-soft">{when.note}</p>}
        </div>
      )}
      <Button variant="outline" className={cx('min-h-14 rounded-[14px] border-amber text-[17px] text-amber', spotted && 'border-2')} aria-pressed={spotted} onClick={() => log.toggle(target)}>
        {spotted && <Check aria-hidden="true" className="size-5" />}{spotted ? 'Spotted' : 'Spotted it'}
      </Button>
      {spotted && <p className="-mt-2 text-center text-[14px] text-soft">{log.pending ? 'Waiting to sync with home.' : 'Saved to your logbook.'}</p>}
      {alertId && isIphone && (
        <div className="flex flex-col gap-1.5 text-center">
          <a href={`contrail://find?pass=${encodeURIComponent(alertId)}`} className="flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm">Find in iPhone app</a>
          <p className="text-[13px] text-soft">Requires the iPhone app connected to this server.</p>
        </div>
      )}
      <CompassNote status={status} ask={ask} />
      {thenRow}
    </>
  );
}

function CompassNote({ status, ask }) {
  if (status === 'live') return <p className="text-sm text-soft">Aim the back of the phone, as if taking a photo.</p>;
  if (status === 'ask') return <Button variant="outline" onClick={ask}><Compass aria-hidden="true" className="size-4" />Use the phone's compass</Button>;
  const why = {
    denied: 'The compass was not allowed',
    none: 'No compass here (it needs a phone and HTTPS)',
    quiet: 'No word from the compass',
    unsure: 'The compass is unsure here (a figure eight with the phone can help)',
  }[status];
  return <p className="text-sm text-soft">{why}, so these are directions from north.</p>;
}

// The sky seen from below: the horizon at the rim, overhead in the middle. With the compass the top
// is where the phone points; without, north.
function Dial({ g, device, target }) {
  const angle = (device ? g.turn : target.from) * Math.PI / 180;
  const k = Math.max(0, Math.min(1, (90 - target.nowElev) / 90)) * 132;
  const x = 150 + Math.sin(angle) * k, y = 150 - Math.cos(angle) * k;
  const label = [`${g.action}${g.amount ? ` ${g.amount}` : ''}`, g.then].filter(Boolean).join(', ');
  return (
    <svg role="img" aria-label={label} viewBox="0 0 300 300" className="mx-auto w-[min(22dvh,220px)] shrink-0">
      <circle cx="150" cy="150" r="138" fill="none" stroke="rgb(255 255 255 / 0.3)" strokeWidth="2" />
      <circle cx="150" cy="150" r="92" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="1.5" />
      <circle cx="150" cy="150" r="46" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="1.5" />
      <path d="M150 150 L150 22" stroke="rgb(255 255 255 / 0.5)" strokeWidth="2" />
      <text x="150" y="16" textAnchor="middle" fill="#fff" fontSize="14" fontWeight="600">{device ? 'Ahead' : 'N'}</text>
      <path d={`M150 150 L${x} ${y}`} stroke="#ffc46b" strokeWidth="5" strokeLinecap="round" />
      <circle cx={x} cy={y} r="13" fill={g.found ? '#ffc46b' : 'none'} stroke="#ffc46b" strokeWidth="3" />
      <circle cx="150" cy="150" r="6" fill="#fff" />
    </svg>
  );
}

// A short buzz about a minute before the best moment (the window's best, else the closest
// approach). Off by default.
function useBuzz(on, target) {
  const done = useRef(new Set());
  const when = target?.window?.best ?? target?.t;
  useEffect(() => {
    if (!on || when == null || when > 60 || when < 45 || done.current.has(target.hex)) return;
    done.current.add(target.hex);
    navigator.vibrate?.([120, 80, 120]);
  }, [on, target?.hex, when]);
}
