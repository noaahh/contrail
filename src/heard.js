// What your antenna hears, on the ground of the map: over how many days, by which receiver and measured how
// (store `heard`), and what came back. Like flown.js, whose place on the map it takes.
import { farthest, HEARD, unpackCells } from '../core/heat.js';
import { fromText } from '../core/varint.js';
import { readGround } from './api.js';
import { HEAT_REFRESH_MS, hideFlown } from './flown.js';
import { store } from './store.js';

const RETRY_MS = 10000;
let cells = null, version = 0, asked = 0, timer = null, last = { days: 7, src: null, measure: 'share' };

async function load(first) {
  const mine = first ? ++asked : asked, h = store.get().heard;
  clearTimeout(timer);
  if (!h) return;
  try {
    if (first || !document.hidden) {
      const r = await readGround(h.days);
      if (mine !== asked || !store.get().heard) return;
      const sources = Object.keys(r.by), src = sources.includes(h.src) ? h.src : sources[0];
      cells = unpackCells(fromText(r.by[src] ?? ''), HEARD.width);
      const known = [...cells.values()].reduce((s, c) => s + c[1], 0);
      store.set({ heardInfo: { state: 'ok', count: cells.size, known, sources, src, since: r.since, horizon: r.horizon, far: farthest(cells, store.get().home), version: ++version } });
    }
  } catch {
    if (mine !== asked || !store.get().heard) return;
    if (first) { store.set({ heardInfo: { state: 'failed', count: 0, sources: [], version } }); timer = setTimeout(() => load(true), RETRY_MS); return; }
  }
  timer = setTimeout(load, HEAT_REFRESH_MS);
}

export function showHeard(more = {}) {
  const was = store.get().heard, next = last = { ...last, ...more }, again = !was || was.days !== next.days || was.src !== next.src;
  if (store.get().flown) hideFlown();
  store.set({ heard: next, ...(again && { heardInfo: { state: 'loading', count: 0, sources: store.get().heardInfo?.sources ?? [], version } }) });
  if (again) { cells = null; load(true); }
}
export function hideHeard() {
  asked++;
  clearTimeout(timer);
  cells = null;
  store.set({ heard: null, heardInfo: null });
}
export const heardCells = () => cells;
