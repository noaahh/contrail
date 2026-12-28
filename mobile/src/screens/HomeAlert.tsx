import { useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { spottedIn } from '@core/sightings.js';
import type { Alert } from '../lib/alert';
import { hhmm } from '../passes/words';
import { useEngine, useLog, useSession } from '../state/session';
import { Btn, half, Pair, T } from '../ui/kit';

export const useAlert = () => { const { alerts } = useSession(); return useSyncExternalStore(alerts.subscribe, alerts.get, alerts.get); };
type Act = [string, () => void];

// A tapped alert until it is known where to look, in the place of the short sheet.
export function HomeAlert({ alert, onMap, onTimeline }: { alert: Alert; onMap: () => void; onTimeline: () => void }) {
  const { alerts, log } = useSession(), { now } = useEngine(), book = useLog(), { pass, state } = alert, s = pass ? (pass.startAt - now) / 1000 : 0;
  const name = pass?.name ?? null, soon = s > 0 ? `in ${s < 60 ? 'under a minute' : `about ${Math.round(s / 60)} min`}` : 'over home now';
  const back: Act = ['Back to sky', alerts.done], timeline: Act = ['Sky timeline', () => { alerts.done(); onTimeline(); }];
  // Recognizes a mark from any time during the same encounter.
  const spotted = pass ? (spottedIn(book.log, pass, pass.bestAt) as { id: string } | null) : null;
  const wait = { title: name ?? 'Over home', lines: ['Checking the sky…'], other: back };
  const view: { title: string; lines: (string | null)[]; other?: Act; main?: Act } | null = {
    checking: { title: 'Over home', lines: [name, 'Checking this pass…'], other: back },
    offline: { title: name ?? 'Over home', lines: ['Can’t check this pass. Connect to your tailnet.'], other: back, main: ['Retry', alerts.retry] as Act },
    ended: { title: 'That pass over home has ended.', lines: [pass && `${name} · ${hhmm(pass.bestAt)}`], other: back, main: pass ? [spotted ? 'Spotted · Undo' : 'Spotted it', () => (spotted ? log.remove(spotted.id) : log.mark(pass, null, pass.bestAt))] as Act : undefined },
    other: { title: 'This pass belongs to another server.', lines: [], main: back },
    over: { title: 'That pass is over.', lines: ['See what’s coming next.'], other: back, main: timeline },
    lost: { title: `Lost track of ${name}`, lines: ['It isn’t in the sky over home right now.'], other: back, main: timeline },
    ask: { title: 'Over home', lines: [`${name} · ${soon}`, 'This alert is for home. The plane may not be visible here.'], other: ['Show home sky', alerts.showHome] as Act, main: ['Check here', () => void alerts.checkHere()] as Act },
    locating: { title: 'Over home', lines: ['Finding where you are…'], other: back },
    nowhere: { title: 'Your location is unavailable', lines: ['Choose where you are to look for this plane.'], other: ['On the map', onMap] as Act, main: ['I’m at home', alerts.imHome] as Act },
    absent: { title: 'This plane isn’t in your sky.', lines: [name], other: back, main: timeline },
    looking: wait, preview: wait, found: wait,
  }[state];
  return (
    <View style={{ paddingTop: 24, paddingHorizontal: 20, paddingBottom: 12 }}>
      <T t="heading" accessibilityRole="header">{view.title}</T>
      <View accessibilityLiveRegion="polite">{view.lines.filter(Boolean).map((l, i) => <T key={l} t={i ? 'body' : 'support'} soft={!i} style={{ marginTop: i ? 14 : 4 }}>{l}</T>)}</View>
      <Pair style={{ marginTop: 16 }}>
        {view.other && <Btn title={view.other[0]} onPress={view.other[1]} style={half} />}
        {view.main && <Btn primary title={view.main[0]} onPress={view.main[1]} style={half} />}
      </Pair>
    </View>
  );
}
