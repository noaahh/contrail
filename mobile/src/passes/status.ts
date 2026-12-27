import { knownAway, lostFix, type Point, type Where } from '../lib/place';
import { strip, type Feed, type Hills, type Plane } from './cue';
import { hhmm, moving } from './words';
import { direction } from '@core/words.js';
import { wrap180 } from '@core/view.js';

// The one status strip under the bearing, from the feed (cue.ts strip) and from where you stand,
// the most useful problem first, with what can be done about it.
export type Do = 'retry' | 'retryPlace' | 'home' | 'place' | 'showHere';
export type Status = { title: string; note?: string; actions: { title: string; do: Do }[] };
const RETRY = { title: 'Retry', do: 'retry' } as const, AGAIN = { title: 'Retry', do: 'retryPlace' } as const;

export function statusOf({ where: w, home, access, chosenHome, feed, network, busy, hills, away, now }: {
  where: Where; home: Point; access: 'checking' | 'unknown' | 'granted' | 'denied' | 'off'; chosenHome: boolean;
  feed: Feed; network: boolean; busy: boolean; hills: Hills; away: boolean; now: number;
}): Status | null {
  if (busy) return { title: 'Two other places are being watched.', actions: [RETRY, { title: 'Use home', do: 'home' }] };
  if (away && feed.state === 'offline') {
    return network ? { title: 'Can’t reach Contrail', note: 'Turn on Tailscale, then try again.', actions: [RETRY] } : { title: 'You’re offline.', note: 'Reconnect, then try again.', actions: [RETRY] };
  }
  const s = strip(feed, hills), p = w.place;
  if (feed.state === 'offline' || feed.state === 'delayed') return { title: s!.title, note: s!.note, actions: s!.retry ? [RETRY] : [] };
  if (w.offer) return { title: 'Your location was found', actions: [{ title: 'Show here', do: 'showHere' }] };
  if (w.fast.on) return { title: 'Moving quickly · positions are approximate', actions: [] };
  if (lostFix(w, now)) return { title: `Last position · ${hhmm(w.fix!.at)}`, actions: [AGAIN] };
  if (p.kind === 'home' && p.why === 'fallback' && !p.approximate) return { title: 'No location fix · showing home', actions: [AGAIN] };
  if (p.kind === 'home' && p.why === 'off' && !chosenHome && (access === 'denied' || access === 'off')) return { title: 'Location off · showing home', actions: [{ title: 'Where you stand', do: 'place' }] };
  return s && p.kind !== 'finding' ? { title: s.title, note: s.note, actions: s.retry ? [RETRY] : [] } : null;
}

// "Ahead · moving left", for a plane out on a walk: from where the view points.
export function ahead(p: Plane, heading: number): string {
  const d = wrap180(p.now.bearing - heading), m = moving(p.motion)?.toLowerCase();
  const side = p.now.elevation > 70 ? 'Almost straight overhead' : Math.abs(d) < 30 ? 'Ahead' : Math.abs(d) > 135 ? 'Behind you' : d < 0 ? 'To your left' : 'To your right';
  return m ? `${side} · ${m}` : side;
}

// How far from home, and whose planes these are: the line under "Where you stand".
export function standLine(w: Where, home: Point, dist: number, away: boolean): string {
  const far = dist < 1000 ? `${Math.max(100, Math.round(dist / 100) * 100)} m` : dist < 10000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist / 1000)} km`;
  if (w.place.kind === 'finding') return 'Finding you…';
  if (w.place.kind === 'home') return w.mode === 'auto' && w.place.why === 'fix' ? 'At home · following your location' : knownAway(w, home) ? 'Home · while you are somewhere else' : 'Your sky from home';
  return `${far} from home · ${away ? 'watching here while you look' : 'using home’s aircraft feed'}`;
}
export const bearingWords = (b: number) => { const s: string = direction(b); return s[0].toUpperCase() + s.slice(1); };
