// What browsers see of one feed: the snapshot JSON, built once per change rather than per request,
// its SSE stream (server/stream.js), and whether anyone is looking. Home has one (server/app.js),
// and so does every visited place (server/visits.js).
import { createStream } from './stream.js';

export const IDLE_GRACE_MS = 60000; // sources that pause when idle keep going this long after the last browser
export const ENRICH_MS = 5000;

// feed: server/feed.js. enrich(list): the aircraft with routes and details. watchedAt: when it was
// last looked at; a new visit starts watched, home starts idle until a browser comes.
export function createView({ feed, enrich, watchedAt = 0, heartbeatMs, minPushMs }) {
  let cache = null, dirty = true, version = 0, lastWatched = watchedAt;
  function current(now = Date.now()) {
    if (cache && !dirty && now - cache.at < ENRICH_MS) return cache; // rebuilt now and then to drop stale planes
    dirty = false;
    const snap = feed.snapshot(now);
    const aircraft = JSON.stringify({ now: snap.now, ac: enrich(snap.ac), sources: snap.sources });
    const runways = JSON.stringify(snap.airports);
    cache = { at: now, version: ++version, aircraft, airports: runways, full: `${aircraft.slice(0, -1)},"airports":${runways}}`, gz: null };
    return cache;
  }
  // The grace period runs from when the last stream closed, not from when it opened.
  const stream = createStream({ current, heartbeatMs, minIntervalMs: minPushMs, onLeave: () => { lastWatched = Date.now(); } });
  const changed = () => { dirty = true; stream.changed(); };
  feed.onChange(changed);
  return {
    current, stream, changed,
    watched: () => { lastWatched = Date.now(); }, // a request for it
    clients: () => stream.clients(),
    lastWatched: (now = Date.now()) => (stream.clients() ? now : lastWatched),
    isWatched: (now = Date.now()) => stream.clients() > 0 || now - lastWatched < IDLE_GRACE_MS,
    close: () => stream.close(),
  };
}
