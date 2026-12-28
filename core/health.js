// How the sources have been doing over time, one value per step: what the server keeps a minute at a
// time (server/station.js) and how the page reads it.
export const MINUTE = 60000;
// The spans on offer, each with a step that leaves a few hundred points.
export const SPANS = [
  { key: '1h', name: 'Hour', ms: 60 * MINUTE, step: MINUTE },
  { key: '24h', name: 'Day', ms: 1440 * MINUTE, step: 5 * MINUTE },
  { key: '7d', name: 'Week', ms: 7 * 1440 * MINUTE, step: 30 * MINUTE },
  { key: '30d', name: 'Month', ms: 30 * 1440 * MINUTE, step: 120 * MINUTE },
];
export const spanOf = (key) => SPANS.find((s) => s.key === key) ?? SPANS[0];

// What happened in a step. No row: Contrail was not running. No polls: nobody was looking, and a source
// that pauses then was not asked.
export const STATES = { ok: 'Answering', some: 'Some requests failed', failed: 'Not answering', paused: 'Not asked, nobody was looking', off: 'Contrail was not running' };
export const stepState = (row) => (!row ? 'off' : !row.polls ? 'paused' : row.fails === 0 ? 'ok' : row.fails < row.polls ? 'some' : 'failed');

// Every step of the span, also those without a row: [{ t, state, ...row }], oldest first.
// Before `since` (the first minute ever kept) and in the minute still running there is nothing to say, so
// the state there is null.
export function steps(rows, { from, to, step, since }) {
  const at = new Map(rows.map((r) => [r.t, r])), out = [];
  for (let t = Math.floor(from / step) * step; t <= to; t += step) {
    const row = at.get(t);
    out.push({ ...row, t, state: !row && (since == null || t + step <= since || t > to - 2 * MINUTE) ? null : stepState(row) });
  }
  return out;
}
// The same state in a row as one stretch: [{ state, from, to }].
export function stretches(list, step) {
  const out = [];
  for (const s of list) {
    if (out.at(-1)?.state === s.state) out.at(-1).to = s.t + step;
    else out.push({ state: s.state, from: s.t, to: s.t + step });
  }
  return out;
}

// How a source is doing now. LATE: this many of its own intervals without an answer.
const LATE = 3;
export function nowState(s, now) {
  if (s.error) return { key: 'failed', words: s.at ? 'Not answering' : 'Never answered' };
  if (!s.at) return { key: 'waiting', words: 'Waiting for the first answer' };
  if (now - s.at > LATE * s.intervalMs + 5000) return s.whenIdle === 'pause' ? { key: 'paused', words: 'Paused, nobody was looking' } : { key: 'failed', words: 'Silent' };
  return { key: 'ok', words: 'Answering' };
}
