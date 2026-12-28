// The planes a fake receiver could hear (bench/receiver.js), from one of three places. Each gives
// { at(now) -> [aircraft as in server/aircraft.js, with pos_at], start?(), stop?() }: what is really up there, before
// any antenna.
import { readFileSync } from 'node:fs';
import { createTraffic } from './traffic.js';

// Snapshots recorded by bench/record.js, played in a loop and shifted to the current time.
export function createReplay(frames, start = Date.now()) {
  const first = frames[0].now, span = frames.at(-1).now - first + 2000;
  return (now) => {
    const lap = Math.floor((now - start) / span), shift = start - first + lap * span;
    let f = frames[0];
    for (const x of frames) { if (x.now + shift <= now) f = x; else break; }
    return { ...f, now: f.now + shift, ac: f.ac.map((a) => ({ ...a, pos_at: a.pos_at + shift })),
      sources: f.sources.map((s) => ({ ...s, at: s.at && s.at + shift })) };
  };
}
export const readFrames = (file) => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

// The sky a running Contrail sees, without what its own receiver adds: this one would hear itself.
const LIVE_MS = 5000;
export function createLive({ url, fetch = globalThis.fetch, everyMs = LIVE_MS }) {
  let list = [], timer = null, failed = null;
  async function pull() {
    try {
      const res = await fetch(`${url.replace(/\/+$/, '')}/api/aircraft`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`${res.status}`);
      const { ac, sources } = await res.json();
      if (sources.some((s) => s.simulated)) throw new Error('that server shows simulated planes itself');
      const others = new Set(sources.filter((s) => !s.own).map((s) => s.id));
      list = ac.filter((a) => others.has(a.src));
      failed = null;
    } catch (e) {
      if (failed !== e.message) console.warn(`live planes from ${url}: ${e.message}`);
      failed = e.message;
    }
  }
  return {
    at: () => list, pull,
    async start() { await pull(); timer = setInterval(pull, everyMs); },
    stop() { clearInterval(timer); },
  };
}

export function createPlanes({ from = 'made-up', url, file, location, radiusNm, count, seed, start }) {
  if (from === 'live') return createLive({ url });
  if (from === 'recording') { const replay = createReplay(readFrames(file), start); return { at: (now) => replay(now).ac }; }
  if (from !== 'made-up') throw new Error(`--from ${from}: must be made-up, live or recording`);
  return { at: createTraffic({ location, radiusNm, count, seed, start }).snapshot };
}
