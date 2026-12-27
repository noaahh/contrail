import { useEffect, useRef, useState } from 'react';
import { APP_NAME } from '../brand.js';
import { isIos, push } from '../push.js';
import { useStore } from './hooks.js';
import { Button, Switch, cx } from './bits.jsx';

const OFF_HOME = [`Open this page in Safari.`, 'Tap Share, then Add to Home Screen.', 'Keep Open as Web App on if shown, then tap Add.', `Open ${APP_NAME} from your Home Screen. Go to Menu, then Pass alerts.`];
const Say = ({ children, ...rest }) => <p className="text-sm text-soft" {...rest}>{children}</p>;

// The menu's "Pass alerts": what stands in the way on this device, or the switch and what it alerts
// for. The states are push.js's, one at a time. What can be chosen comes from the server.
export function Alerts() {
  const { state, permission, alerts, offline, offer } = useStore((s) => s.push);
  const [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState(null), [draft, setDraft] = useState(null);
  // Permission may have been given or taken in the settings meanwhile, or the subscription ended.
  useEffect(() => {
    push.check();
    const again = () => { if (!document.hidden) push.check(); };
    addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => { removeEventListener('focus', again); document.removeEventListener('visibilitychange', again); };
  }, []);

  useEffect(() => setFailed(null), [state, offline]); // what failed before does not matter any more
  // Runs one change; when it fails, what was confirmed is shown again and Retry repeats it.
  const run = (change) => {
    setFailed(null);
    return change().catch((e) => { console.warn('alerts:', e.message); setFailed(() => () => run(change)); });
  };
  const enable = () => { setAsking(false); setBusy(true); run(() => push.enable()).finally(() => setBusy(false)); }; // straight from the tap: the browser asks now or never
  const turnOn = () => { setFailed(null); if (permission === 'granted') enable(); else setAsking(true); };
  const turnOff = () => { setBusy(true); run(() => push.disable()).finally(() => setBusy(false)); };
  const change = (patch) => { setDraft(patch); run(() => push.setAlerts(patch)).finally(() => setDraft(null)); };

  const consent = asking && (
    <div className="flex flex-col gap-3">
      <Say>Allow {APP_NAME} to send a notification a few minutes before a good pass over home.</Say>
      <div className="flex gap-2">
        <Button variant="outline" onClick={enable}>Continue</Button>
        <Button variant="plain" onClick={() => setAsking(false)}>Not now</Button>
      </div>
    </div>
  );
  const problem = failed && (
    <div role="alert" className="flex min-h-11 items-center justify-between gap-3 text-sm text-amber">
      Couldn’t save changes.<Button variant="outline" onClick={failed}>Retry</Button>
    </div>
  );
  const shown = alerts && { ...alerts, ...draft };

  if (offline) return (
    <div className="flex flex-col gap-3">
      <Say role="status">Connect to your tailnet to change alerts.</Say>
      <Button variant="outline" className="self-start" onClick={() => (state === 'checking' ? location.reload() : push.check())}>Retry</Button>
      {state === 'on' && shown && <div className="flex flex-col gap-1"><Preferences alerts={shown} offer={offer} readOnly /></div>}
    </div>
  );
  if (state === 'checking') return <Say role="status">Checking alerts…</Say>;
  if (state === 'server-off') return <Say>This server doesn’t offer pass alerts.</Say>;
  if (state === 'needs-install') return (
    <div className="flex flex-col gap-3">
      <h2 className="text-[22px] leading-tight font-semibold">Add {APP_NAME} to your Home Screen</h2>
      <ol className="flex list-inside list-decimal flex-col gap-3 text-sm leading-relaxed text-soft">{OFF_HOME.map((step) => <li key={step}>{step}</li>)}</ol>
    </div>
  );
  if (state === 'insecure') return <Say>Open {APP_NAME} over HTTPS to receive alerts.</Say>;
  if (state === 'unsupported') return <Say>This browser can’t receive pass alerts.</Say>;
  if (state === 'denied') return (
    <div className="flex flex-col gap-1">
      <p className="text-[15px]">Notifications are off for {APP_NAME}.</p>
      <Say>{isIos(navigator) ? `In Settings, open Notifications, choose ${APP_NAME} and allow notifications.` : 'Allow notifications in this site’s browser settings.'}</Say>
    </div>
  );
  if (state === 'lapsed') return (
    <div className="flex flex-col gap-3">
      <Say role="status">{busy ? 'Turning on…' : 'This device stopped receiving alerts.'}</Say>
      {consent || <Button variant="outline" className="self-start" disabled={busy} onClick={turnOn}>Reconnect alerts</Button>}
      {problem}
    </div>
  );
  const on = state === 'on';
  return (
    <div className="flex flex-col gap-1">
      <Switch label="Alert me on this device" hint="Only for passes worth seeing over home." checked={on} disabled={busy} onChange={(v) => (v ? turnOn() : turnOff())} />
      {busy && !on && <Say role="status">Turning on…</Say>}
      {!on && consent}
      {on && shown && <Preferences alerts={shown} offer={offer} change={change} />}
      {problem}
    </div>
  );
}

const field = 'min-h-11 rounded-xl border border-line bg-tint px-3 text-sm text-ink';
const Row = ({ label, children }) => <label className="flex min-h-12 items-center justify-between gap-4"><span className="text-[15px]">{label}</span>{children}</label>;

function Preferences({ alerts, offer, change, readOnly = false }) {
  const { quietHours: quiet } = alerts, times = useRef(null);
  if (quiet) times.current = quiet; // off and on again: the same times
  const pick = (key, words) => {
    // One set elsewhere may not be among the choices.
    const values = [...new Set([...(offer?.choices[key] ?? []), alerts[key]])].sort((a, b) => a - b);
    return (
      <select value={alerts[key]} disabled={readOnly} onChange={(e) => change({ [key]: +e.target.value })} className={field}>
        {values.map((v) => <option key={v} value={v} className="bg-[#0b111c]">{words(v)}</option>)}
      </select>
    );
  };
  return (
    <>
      <Row label="Alert me">{pick('leadS', (v) => `${Math.round(v / 6) / 10} min before`)}</Row>
      <Row label="Minimum height">{pick('minElev', (v) => `${v}° up`)}</Row>
      <Switch label="Quiet hours" checked={!!quiet} disabled={readOnly} onChange={(on) => change({ quietHours: on ? times.current ?? offer.defaults.quietHours : null })} />
      {quiet && <Quiet key={`${quiet.from} ${quiet.to}`} quiet={quiet} readOnly={readOnly} change={change} />}
      <Types key={`${alerts.types}`} types={alerts.types} readOnly={readOnly} change={change} />
      <Row label="At most">{pick('maxPerHour', (v) => `${v} per hour`)}</Row>
    </>
  );
}

// In home's time, whatever this device's clock says. Saved on leaving the field: a time is typed in parts.
function Quiet({ quiet, change, readOnly }) {
  const [at, setAt] = useState(quiet), same = at.from === at.to;
  const save = () => { if (!same && at.from && at.to && (at.from !== quiet.from || at.to !== quiet.to)) change({ quietHours: at }); };
  const time = (key) => (
    <input type="time" value={at[key]} disabled={readOnly} aria-invalid={same} onChange={(e) => setAt({ ...at, [key]: e.target.value })} onBlur={save} className={cx(field, 'tabular-nums [color-scheme:dark]')} />
  );
  return (
    <>
      <Row label="From">{time('from')}</Row>
      <Row label="Until">{time('to')}</Row>
      {same && <p role="alert" className="text-right text-[13px] text-amber">Choose different times.</p>}
    </>
  );
}

function Types({ types, change, readOnly }) {
  const words = types?.join(', ') ?? '', [text, setText] = useState(null), [bad, setBad] = useState(false);
  const save = () => {
    const list = [...new Set(text.toUpperCase().split(/[\s,]+/).filter(Boolean))];
    if (!list.every((t) => /^[A-Z0-9]{2,4}$/.test(t))) return setBad(true);
    setText(null); setBad(false);
    if (list.join(', ') !== words) change({ types: list.length ? list : null });
  };
  return (
    <>
      <Row label="Aircraft types">
        {text === null
          ? <button type="button" disabled={readOnly} onClick={() => setText(words)} className={cx(field, 'max-w-[60%] truncate')}>{words || 'All types'}</button>
          : <input autoFocus value={text} placeholder="A319, A359" autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-invalid={bad} enterKeyHint="done"
              onChange={(e) => { setText(e.target.value); setBad(false); }} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
              className={cx(field, 'w-44 text-right placeholder:text-soft')} />}
      </Row>
      {bad && <p role="alert" className="text-right text-[13px] text-amber">Use aircraft type codes.</p>}
    </>
  );
}
