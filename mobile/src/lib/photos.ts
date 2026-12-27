// The reference photo of the chosen plane: one request per address, kept on this phone. Everything
// is filed under the photo's own address, so a late answer can never show on another plane.
export const WAIT_MS = 8000, STEADY_MS = 250;
export type Entry = { state: 'looking' | 'absent' | 'loading' | 'failed' } | { state: 'ready'; uri: string };

// An https address as the server passes it on, and whose it is. null: not one to ask.
export function photoUrl(v: unknown): { url: string; host: string } | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.hostname && !u.username && !u.password ? { url: u.href, host: u.hostname } : null;
  } catch { return null; }
}

export function createPhotos({ cached, download, discard, waitMs = WAIT_MS }: {
  cached: (url: string) => Promise<string | null>; download: (url: string, signal: AbortSignal) => Promise<string>; discard: (url: string) => void; waitMs?: number;
}) {
  const entries = new Map<string, Entry>(), running = new Map<string, AbortController>(), subs = new Set<() => void>();
  let state: { entries: ReadonlyMap<string, Entry> } = { entries };
  const publish = () => { state = { entries: new Map(entries) }; subs.forEach((fn) => fn()); };
  const put = (url: string, e: Entry) => { entries.set(url, e); publish(); };
  return {
    get: () => state,
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
    // Is it here already? Nothing is sent for this.
    async look(url: string) {
      if (entries.has(url)) return;
      put(url, { state: 'looking' });
      const uri = await cached(url).catch(() => null);
      if (entries.get(url)?.state === 'looking') put(url, uri ? { state: 'ready', uri } : { state: 'absent' });
    },
    async load(url: string) {
      const was = entries.get(url)?.state;
      if (was === 'ready' || was === 'loading') return;
      const mine = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      running.set(url, mine);
      put(url, { state: 'loading' });
      try {
        // Not every fetch gives up when it is told to.
        const uri = await Promise.race([download(url, mine.signal), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('photo: too slow')), waitMs); })]);
        if (running.get(url) === mine) put(url, { state: 'ready', uri });
      } catch { if (running.get(url) === mine) put(url, { state: 'failed' }); }
      clearTimeout(timer);
      if (running.get(url) === mine) { running.delete(url); mine.abort(); }
    },
    // Another plane was chosen: what is on its way is given up.
    leave(url: string) { const c = running.get(url); if (c) { running.delete(url); c.abort(); put(url, { state: 'absent' }); } },
    // It came, but is no picture.
    broken(url: string) { discard(url); put(url, { state: 'failed' }); },
  };
}
export type Photos = ReturnType<typeof createPhotos>;

// What the small preview and the large photo show. 'still': their place, held by a tint; null: no
// room taken. Flight data also has a button after a failure ('retry'), and says when there is no
// photo of this aircraft ('none'): about half of them have none on file.
export type Shown = { small: 'photo' | 'still' | null; large: 'photo' | 'still' | 'retry' | 'none' | null };
export function shown({ meta, url, entry, network }: { meta: string; url: string | null; entry?: Entry; network: boolean }): Shown {
  const both = (x: 'photo' | 'still' | null): Shown => ({ small: x, large: x });
  if (url && entry?.state === 'ready') return both('photo');
  if (!network) return both(null);
  if (!url) return meta === 'pending' ? both('still') : { small: null, large: 'none' };
  return entry?.state === 'failed' ? { small: 'still', large: 'retry' } : both('still');
}
