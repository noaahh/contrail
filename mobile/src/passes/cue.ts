import { direction } from '@core/words.js';
import { at, from, hhmm, inTime, look, moving, overhead, type Fit, type Where } from './words';

// What the app says about one plane and about the feed: every override in the design's table
// "Time and data rules" is decided here, once, for Sky, Upcoming, a selection and Find.

export type Plane = {
  id: string; hex: string; name: string;
  callsign: string | null; registration: string | null; type: string | null; aircraft: string | null; airline: string | null;
  origin: string | null; destination: string | null; originCity: string | null; destinationCity: string | null;
  routeStatus: 'pending' | 'none' | 'error' | 'ok'; progress: number | null; fit: Fit; // how far along it, and whether it flies that way
  now: Where & { dist: number };
  hidden: 'hill' | 'blocked' | null; // behind something right now
  inView: boolean;                   // high enough and with nothing in front of it
  opening: (Where & { at: number }) | null; // when and where it comes into view
  closesAt: number | null;
  pass: boolean;     // comes over home, rather than somewhere else in the sky
  receding: boolean; // past its closest
  turning: boolean;
  motion: string | null;
  fixAt: number;
  lostAt: number | null; // no news of it since, though the feed is fine
  reason: string | null; // why it is recommended
  altFt: number; level: string; gs: number | null; vs: number; vsKnown: boolean; track: number | null; source: string | null; squawk: string | null;
  manufacturer: string | null; photo: string | null; metaStatus: string; // the server's lookup of this aircraft: pending, ok, none or error
};

export const FEED_LATE_MS = 15000, FEED_GONE_MS = 60000, SLOW_MS = 8000;
export type Feed =
  | { state: 'starting'; slow: boolean }
  | { state: 'live' | 'delayed'; at: number }
  | { state: 'offline'; at: number | null };

// goodAt: when the server last heard the sky itself (server time), null before the first time.
export function feedState({ now, since, goodAt, network }: { now: number; since: number; goodAt: number | null; network: boolean }): Feed {
  if (goodAt == null) return !network || now - since > FEED_GONE_MS ? { state: 'offline', at: null } : { state: 'starting', slow: now - since >= SLOW_MS };
  const age = now - goodAt;
  if (!network || age >= FEED_GONE_MS) return { state: 'offline', at: goodAt };
  // Back from a pause: what is on file is old, but the server has only just been asked again.
  if (age > FEED_LATE_MS) return now - since < SLOW_MS ? { state: 'starting', slow: false } : { state: 'delayed', at: goodAt };
  return { state: 'live', at: goodAt };
}

export type Hills = 'loading' | 'ready' | 'flat' | 'none';
// 'none': the server is set to a flat horizon on purpose. 'flat': the hills should be there and are not.
export const verified = (h: Hills) => h === 'ready' || h === 'none';

export type Strip = { title: string; note?: string; retry?: boolean };
// The one status line under the bearing pill: the problem you can do most about.
export function strip(feed: Feed, hills: Hills): Strip | null {
  if (feed.state === 'offline') {
    return feed.at == null ? { title: 'Connect to load your sky.', note: 'Check your tailnet.', retry: true }
      : { title: `Offline · last update ${hhmm(feed.at)}`, note: 'Check your tailnet.', retry: true };
  }
  if (feed.state === 'starting') return feed.slow ? { title: 'Checking the sky…', retry: true } : null;
  if (feed.state === 'delayed') return { title: `Updates delayed · ${hhmm(feed.at)}` };
  if (hills === 'loading') return { title: 'Loading the hills · heights estimated' };
  if (hills === 'flat') return { title: 'Hills unavailable · heights estimated', retry: true };
  return null;
}

export type Cue = {
  kind: 'open' | 'visible' | 'forecast' | 'hidden' | 'unclear' | 'turning' | 'leaving' | 'ended' | 'lost' | 'paused';
  time: string | null;   // beside the name
  status: string | null; // in place of the time and the line under it
  line: string;
  body: string;          // the sentence on a selected plane
  detail: string | null;
  find: boolean; spot: boolean; back: boolean;
  aim: 'live' | 'opening' | null; // what Find may point at
  lock: boolean;         // whether Find may say it is there
};

export function cueOf(p: Plane, { now, feed, hills }: { now: number; feed: Feed; hills: Hills }): Cue {
  const base = { time: null, status: null, detail: null, find: false, spot: true, back: false, aim: null, lock: false } as const;
  const word = (status: string, line: string) => ({ status, line, body: line });
  if (feed.state !== 'live') return { ...base, kind: 'paused', line: at(p.now), body: at(p.now) };
  if (p.lostAt != null) return { ...base, kind: 'lost', ...word(`Lost track of ${p.name}`, `Last seen at ${hhmm(p.lostAt)}.`), back: now - p.lostAt >= FEED_GONE_MS };
  const sure = verified(hills), motion = moving(p.motion);
  const detail = [motion, `${Math.max(0, Math.round(p.now.elevation))}° up`].filter(Boolean).join(' · ');
  if (p.turning) {
    return { ...base, kind: 'turning', ...word('Turning · timing uncertain', `Watch the sky to the ${direction(p.now.bearing)}.`), find: p.inView, aim: p.inView ? 'live' : null, lock: p.inView && sure };
  }
  if (p.inView) {
    const live = { ...base, line: at(p.now), body: look(p.now), detail, find: true, aim: 'live', lock: sure } as const;
    if (p.receding) return { ...live, kind: 'leaving', status: 'Moving away' };
    // Without the hills nobody can say that it is clear, only where it is.
    return p.pass ? { ...live, kind: 'open', time: sure ? 'Look now' : null } : { ...live, kind: 'visible' };
  }
  const o = p.opening && p.opening.at > now ? p.opening : null;
  if (o) {
    const when = inTime(o.at - now);
    const ahead = { ...base, find: true, aim: 'opening', detail: p.reason } as const;
    if (p.hidden && sure) {
      const line = overhead(o) ? `Look almost straight overhead ${when}.` : `Look ${direction(o.bearing)} ${when}.`;
      return { ...ahead, kind: 'hidden', ...word(behind(p.hidden), line) };
    }
    return { ...ahead, kind: 'forecast', time: when, line: from(o), body: look(o, when) };
  }
  if (p.pass && ((p.closesAt != null && p.closesAt <= now) || p.receding)) return { ...base, kind: 'ended', ...word('That pass has ended.', at(p.now)), back: true };
  if (p.hidden) return { ...base, kind: 'unclear', ...word(behind(p.hidden), 'No clear view predicted.') };
  return { ...base, kind: 'unclear', line: at(p.now), body: 'No clear view predicted.', detail };
}
// Moving quickly there is nothing to steer to: the same plane without a way there. What is lost,
// over or paused has no Find to begin with and keeps its own words.
export const whileQuick = (c: Cue): Cue => (c.find ? { ...c, time: null, status: null, body: 'Find resumes when you slow down.' } : c);
const behind = (h: 'hill' | 'blocked') => (h === 'hill' ? 'Behind the hills' : 'Blocked from home');

// The summary when there is no plane to feature.
export function emptyCue(feed: Feed, aircraft: number): { title: string; line: string | null } {
  if (feed.state === 'starting') return { title: 'Checking the sky…', line: null };
  if (feed.state === 'offline') return feed.at == null ? { title: 'Connect to load your sky.', line: null } : { title: 'Offline', line: 'Your sky comes back when you reconnect.' };
  return { title: aircraft ? 'Nothing coming over yet' : 'The sky is quiet.', line: aircraft ? 'Tap a plane or check back later.' : null };
}

// What a row in Upcoming, a widget and the Live Activity say about an opening.
export const rowTime = (p: Plane, c: Cue, now: number) =>
  c.time ?? (p.opening && p.opening.at > now && c.kind !== 'turning' ? inTime(p.opening.at - now) : null);
