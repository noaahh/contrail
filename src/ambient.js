// Ambient mode: left alone for a while, the view turns slowly to the next plane over you, tracks
// it, and moves on to the one after. Any input hands control straight back and starts the wait
// again. A pure state machine; the scene feeds it ticks and input and carries out its effects.
export const IDLE_MS = 30000;      // quiet this long before it starts
export const TURN_MS = 6000;       // a slow turn to the plane
export const MIN_TRACK_MS = 15000; // stay with a plane at least this long before moving on

export const initial = (at = 0) => ({ mode: 'waiting', since: at, hex: null });

// Someone touched, dragged, scrolled or pressed a key. effect 'release': stop turning or tracking,
// leave the view where it is.
export function input(s, at) {
  return { state: initial(at), effect: s.mode === 'waiting' ? null : 'release' };
}

// Once a second. ctx: { enabled, blocked, next, present }: the setting; something else owns the
// view (a plane is open or followed, the map, the compass, a sheet covers the sky); the next
// pass's hex or null; whether the plane being tracked is still around.
// effects: 'release', { turnTo: hex }, { track: hex }.
export function tick(s, at, { enabled, blocked, next, present }) {
  if (!enabled || blocked) return { state: initial(at), effect: s.mode === 'waiting' ? null : 'release' };
  if (s.mode === 'waiting') {
    if (at - s.since < IDLE_MS || !next) return { state: s, effect: null };
    return { state: { mode: 'turning', since: at, hex: next }, effect: { turnTo: next } };
  }
  if (!present) { // the plane went away (landed, out of range)
    return next ? { state: { mode: 'turning', since: at, hex: next }, effect: { turnTo: next } } : { state: initial(at), effect: 'release' };
  }
  if (s.mode === 'turning') {
    if (at - s.since < TURN_MS) return { state: s, effect: null };
    return { state: { mode: 'tracking', since: at, hex: s.hex }, effect: { track: s.hex } };
  }
  // tracking: once it has passed (it is no longer the next pass) and has had its time, move on
  if (next && next !== s.hex && at - s.since >= MIN_TRACK_MS) {
    return { state: { mode: 'turning', since: at, hex: next }, effect: { turnTo: next } };
  }
  return { state: s, effect: null };
}
