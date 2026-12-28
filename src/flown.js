// The recorded ways of planes on the map (server/tracks.js): which ones are asked for (store `flown`), and
// what came back. The points stay here, the store only learns how many there are: it compares all it is given.
import { FLIGHT_MS, SPANS, unpackText } from '../core/tracks.js';
import { worldX, worldY } from '../core/mercator.js';
import { readTracks } from './api.js';
import { store } from './store.js';

const REFRESH_MS = 30000, AROUND_MS = 60000;
let tracks = [], version = 0, asked = 0, timer = null, upTo = 0;
let last = { span: '24h', src: '' };

// x, y: map units at zoom 0 (core/mercator.js). box: what they cover.
function ready({ data, ...t }) {
  const points = unpackText(data), x = Float64Array.from(points, (p) => worldX(p.lon, 0)), y = Float64Array.from(points, (p) => worldY(p.lat, 0));
  return { ...t, points, x, y, box: [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] };
}
function keep(list, info) {
  tracks = list;
  version++;
  const srcs = new Map(list.map((t) => [t.src, { id: t.src, own: t.own }]));
  store.set({ flownInfo: { state: 'ok', count: list.length, more: false, sources: [...srcs.values()].sort((a, b) => b.own - a.own), version, ...info } });
}

// The first answer is all of the span, later ones only what went on since.
async function load(first) {
  const mine = first ? ++asked : asked, f = store.get().flown;
  clearTimeout(timer);
  if (!f) return;
  try {
    if (f.one) {
      const { firstAt, lastAt, at, hex, src } = f.one;
      const all = (await readTracks({ hex, since: (firstAt ?? at) - AROUND_MS, until: (lastAt ?? at) + AROUND_MS })).tracks;
      if (mine === asked) keep(all.filter((t, _, l) => t.src === (l.some((x) => x.src === src) ? src : l[0].src)).map(ready));
      return;
    }
    const { ms } = SPANS.find((s) => s.key === f.span);
    const r = !first && document.hidden ? null : await readTracks({ since: first ? Date.now() - ms : upTo });
    if (mine !== asked) return;
    if (r) {
      const fresh = r.tracks.map(ready), ids = new Set(fresh.map((t) => t.id));
      upTo = r.now - 5000;
      keep(first ? fresh : [...fresh, ...tracks.filter((t) => !ids.has(t.id) && t.to >= r.now - ms)], { more: first ? r.more : !!store.get().flownInfo?.more });
    }
  } catch (e) {
    if (mine !== asked) return;
    store.set({ flownInfo: { ...(store.get().flownInfo ?? { count: 0, sources: [], version }), state: first ? 'failed' : 'ok' } });
    if (first) { timer = setTimeout(() => load(true), REFRESH_MS / 3); return; }
  }
  timer = setTimeout(load, REFRESH_MS);
}

// one: a recorded pass, to see only its way; nothing: every plane's over the span last chosen.
export function showFlown({ one = null, ...more } = {}) {
  const was = store.get().flown, next = { ...last, ...more, one };
  if (!one) last = { span: next.span, src: next.src };
  const again = !was || !!was.one || !!one || was.span !== next.span;
  store.set({ flown: next, ...(again && { flownInfo: { state: 'loading', count: 0, sources: store.get().flownInfo?.sources ?? [], version } }) });
  if (again) { tracks = []; load(true); }
}
export function hideFlown() {
  asked++;
  clearTimeout(timer);
  tracks = [];
  store.set({ flown: null, flownInfo: null });
}
export const flownTracks = () => { const { src } = store.get().flown ?? {}; return src ? tracks.filter((t) => t.src === src) : tracks; };

// What is on record of the flight a plane is on now, from the source that knows most of it.
export async function wayUntilNow(hex) {
  const { tracks: found } = await readTracks({ hex, since: Date.now() - FLIGHT_MS, limit: 10 });
  const best = found.sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  return best ? unpackText(best.data) : [];
}
