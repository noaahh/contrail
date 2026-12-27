// Which plane the phone points at: Find the other way round. One step at a time on the UI thread;
// the state is changed in place. It ranks and never decides: a likely plane is still a guess.
export type Candidate = { id: string; error: number }; // degrees between the phone's back and the plane
export type Match = { kind: 'steady' | 'likely' | 'which' | 'none'; ids: string[] };
export type Matcher = {
  order: string[]; since: number | null; empty: number | null; rival: number | null; // since when another one leads
  settled: boolean; likely: boolean; from: number[] | null; movedAt: number | null; still: number[] | null;
};
export const newMatcher = (): Matcher => { 'worklet'; return { order: [], since: null, empty: null, rival: null, settled: false, likely: false, from: null, movedAt: null, still: null }; };

const SETTLE_MS = 450, LEAD_DEG = 4, LEAD_MS = 600, KEEP_DEG = 3, CLEAR_DEG = 10, APART_DEG = 8, STEADY_DEG = 6, IDLE_MS = 45000, STILL_DEG = 3;
export const LOOSE_DEG = 25; // while the hills load, what is in view is less certain
export const within = (accuracy: number | null, loading: boolean) => { 'worklet'; const d = Math.max(15, (accuracy ?? 20) + 6); return loading ? Math.max(LOOSE_DEG, d) : d; };
const apart = (a: number[], b: number[]) => { 'worklet'; return (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI; };

// axis: where the back of the phone points (a unit vector). most: from `within`.
export function match(m: Matcher, now: number, axis: number[], all: Candidate[], most: number): Match {
  'worklet';
  if (!m.still || apart(m.still, axis) > STILL_DEG) { m.still = [axis[0], axis[1], axis[2]]; m.movedAt = now; }
  const near = all.filter((c) => c.error <= most + (m.order.includes(c.id) ? KEEP_DEG : 0)).sort((a, b) => a.error - b.error);
  // The first answer waits until the phone is held steady.
  if (!m.settled) {
    if (!m.from || apart(m.from, axis) > STEADY_DEG) { m.from = [axis[0], axis[1], axis[2]]; m.since = now; }
    if (now - m.since! < SETTLE_MS) return { kind: 'steady', ids: [] };
    m.settled = true;
    m.order = near.map((c) => c.id);
  }
  if (!near.length) {
    m.empty ??= now;
    if (now - m.empty >= SETTLE_MS) { m.order = []; m.likely = false; m.rival = null; }
    return m.order.length ? { kind: m.likely ? 'likely' : 'which', ids: m.order.slice() } : { kind: 'none', ids: [] };
  }
  m.empty = null;
  const error = (id: string) => { 'worklet'; return near.find((c) => c.id === id)!.error; };
  // Rows keep their places: those that left go, new ones come last, and the order is made anew only
  // when another plane has clearly been closer for a while.
  m.order = [...m.order.filter((id) => near.some((c) => c.id === id)), ...near.filter((c) => !m.order.includes(c.id)).map((c) => c.id)];
  if (near[0].id !== m.order[0] && near[0].error + LEAD_DEG <= error(m.order[0])) {
    m.rival ??= now;
    if (now - m.rival >= LEAD_MS) { m.order = near.map((c) => c.id); m.rival = null; }
  } else m.rival = null;
  // One that stands out, with a little room before it stops doing so.
  const first = error(m.order[0]), next = Math.min(Infinity, ...near.filter((c) => c.id !== m.order[0]).map((c) => c.error)), slack = m.likely ? 2 : 0;
  m.likely = first <= CLEAR_DEG + slack && next - first >= APART_DEG - slack;
  return { kind: m.likely ? 'likely' : 'which', ids: m.order.slice() };
}
// Nobody is pointing any more: the phone lies still.
export const idle = (m: Matcher, now: number) => { 'worklet'; return m.movedAt != null && now - m.movedAt >= IDLE_MS; };

// "Higher, moving left": what tells one row from the others, from where they are off the aim.
export function besideWords(me: { right: number; up: number; dist: number }, others: { right: number; up: number; dist: number }[], moving: string | null): string {
  const mean = (k: 'right' | 'up' | 'dist') => others.reduce((s, o) => s + o[k], 0) / Math.max(1, others.length);
  const x = me.right - mean('right'), y = me.up - mean('up');
  const side = !others.length ? null : Math.max(Math.abs(x), Math.abs(y)) < 1.5 ? (me.dist < mean('dist') ? 'Closer' : 'Farther away') : Math.abs(y) >= Math.abs(x) ? (y > 0 ? 'Higher' : 'Lower') : x > 0 ? 'To the right' : 'To the left';
  return side && moving ? `${side}, ${moving.toLowerCase()}` : side ?? moving ?? '';
}
