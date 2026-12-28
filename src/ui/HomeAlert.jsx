import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { samePass } from '../../core/alert.js';
import { homeAlert } from '../home-alert.js';
import { clock, openingCue } from '../../core/outside.js';
import { direction, height } from '../../core/words.js';
import { useSkyFirst, useStore } from './hooks.js';
import { Button, cx } from './bits.jsx';

const Main = (props) => <Button variant="amber" className="min-h-[52px] rounded-[14px] text-base font-semibold" {...props} />;
const Other = (props) => <Button variant="plain" className="min-h-[52px] rounded-[14px] bg-tint text-base font-semibold" {...props} />;

// A tapped alert, until it is known where to look: a sheet at the bottom of a phone, a card on a
// wide window. What each state means: home-alert.js.
export function HomeAlert({ log, wide }) {
  const alert = useStore((s) => s.alert), panel = useStore((s) => s.panel), zone = useStore((s) => s.homeTimeZone) ?? undefined, sky = useSkyFirst(), back = sky ? 'Back to sky' : 'Back to the map';
  const row = useStore((s) => s.alert?.state === 'here' && s.passes.find((p) => samePass(s.alert.pass, p)));
  useStore((s) => s.status?.age); // "in about 4 min" goes on counting
  if (!alert || panel || ['home', 'preview', 'picking'].includes(alert.state)) return null;
  const { state, pass } = alert, at = pass && new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', timeZone: zone }).format(pass.bestAt);
  const s = pass && (pass.startAt - Date.now()) / 1000;
  const soon = pass && (s > 0 ? `in ${s < 60 ? 'under a minute' : `about ${Math.round(s / 60)} min`}` : 'over home now');
  const spotted = state === 'ended' && pass && log.spotted(pass, pass.bestAt);
  const view = {
    checking: { title: 'Over home', lines: [pass?.name, 'Checking this pass…'] },
    offline: { title: pass?.name ?? 'Over home', lines: ['Can’t check this pass. Connect to your tailnet.'], other: [back, homeAlert.done], main: ['Retry', homeAlert.retry] },
    ended: {
      title: 'That pass over home has ended.', lines: [pass && `${pass.name} · ${at}`],
      main: pass && [spotted ? 'Spotted' : 'Spotted it', () => log.toggle(pass, pass.bestAt)], other: [back, homeAlert.done],
    },
    ask: { title: 'Over home', lines: [`${pass?.name} · ${soon}`, 'This alert is for home. The plane may not be visible here.'], other: [sky ? 'Show home sky' : 'Look from home', homeAlert.showHome], main: ['Check here', homeAlert.checkHere] },
    locating: { title: 'Over home', lines: ['Finding where you are…'], other: [back, homeAlert.done] },
    nowhere: { title: 'Your location is unavailable', lines: ['Choose where you are to look for this plane.'], other: ['On the map', homeAlert.pickOnMap], main: ['I’m at home', homeAlert.home] },
    looking: { title: pass?.name, lines: ['Checking the sky…'], other: [back, homeAlert.done] },
    here: {
      title: pass?.name, lines: [row?.window && (openingCue(row.window) ?? `Look ${direction(row.from)}, ${height(row.nowElev)}. Out of sight in ${clock(row.window.end)}.`)],
      other: [back, homeAlert.done], main: sky && ['Find plane', homeAlert.find],
    },
    absent: { title: 'This plane isn’t in your sky.', lines: [pass?.name], other: [back, homeAlert.done], main: ['Sky timeline', () => homeAlert.done('tonight')] },
  }[state];
  return createPortal(
    <section role="dialog" aria-labelledby="alert-title" data-interactive
      className={cx('sheet fixed z-20 flex flex-col gap-3 border-line p-5 text-ink', wide ? 'bottom-6 left-1/2 w-[400px] -translate-x-1/2 rounded-2xl border' : 'inset-x-0 bottom-0 min-h-[250px] rounded-t-[20px] border-t pb-[max(1.25rem,env(safe-area-inset-bottom))]')}>
      <h2 id="alert-title" className="text-2xl leading-tight font-semibold">{view.title}</h2>
      <div aria-live="polite" className="flex flex-col gap-3">{view.lines.filter(Boolean).map((l) => <p key={l} className="text-[15px] leading-relaxed text-soft">{l}</p>)}</div>
      {(view.main || view.other) && (
        <div className={cx('mt-auto grid gap-2.5 pt-1', view.main && view.other && 'grid-cols-2')}>
          {view.other && <Other onClick={() => view.other[1]()}>{view.other[0]}</Other>}
          {view.main && <Main onClick={() => view.main[1]()} aria-pressed={state === 'ended' ? !!spotted : undefined}>{spotted && <Check aria-hidden="true" className="size-5" />}{view.main[0]}</Main>}
        </div>
      )}
      {spotted && <p role="status" className="text-center text-[13px] text-soft">{log.pending ? 'Waiting to sync with home.' : 'Saved to your logbook.'}</p>}
    </section>,
    document.body,
  );
}

// Over the sky while it is shown from somewhere else because of an alert.
export function ViewedFrom({ className, style }) {
  const label = useStore((s) => (s.alert?.state === 'preview' ? s.alert.label : null)), elsewhere = useStore((s) => !!s.settings.place), sky = useSkyFirst();
  if (!label) return null;
  return (
    <div data-interactive style={style} className={cx('glass flex items-center justify-between gap-3 rounded-2xl py-1.5 pr-1.5 pl-4', className)}>
      <span className="text-sm font-semibold whitespace-nowrap">{label}</span>
      <Button variant="plain" className="whitespace-nowrap text-amber" onClick={() => homeAlert.done()}>{elsewhere ? 'Return to Here' : sky ? 'Back to sky' : 'Back to the map'}</Button>
    </div>
  );
}
