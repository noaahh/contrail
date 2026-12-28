import { useEffect, useSyncExternalStore } from 'react';
import type { Plane } from '../passes/cue';
import { photoUrl, shown, STEADY_MS } from '../lib/photos';
import { useEngine, useSession } from './session';

// The chosen plane's details from the server (its photo's address among them), and that photo.
// open: Flight data is up, so there is no waiting to see whether the choice stays.
export function usePhoto(plane: Plane | null, open: boolean) {
  const { api, engine, photos } = useSession(), { network } = useEngine(), s = useSyncExternalStore(photos.subscribe, photos.get, photos.get);
  const hex = plane?.hex, known = plane?.metaStatus === 'ok' || plane?.metaStatus === 'none';
  useEffect(() => {
    if (!hex || known || !network) return;
    let on = true, timer: ReturnType<typeof setTimeout>;
    const ask = () => api.readFlight(hex).then((m: any) => {
      if (!on) return;
      engine.setMeta(hex, m);
      if (m?.status !== 'ok' && m?.status !== 'none') timer = setTimeout(ask, m?.status === 'pending' ? 3000 : 15000);
    }).catch(() => { if (on) { engine.setMeta(hex, { status: 'error' }); timer = setTimeout(ask, 15000); } });
    ask();
    return () => { on = false; clearTimeout(timer); };
  }, [hex, known, network]);

  const at = photoUrl(plane?.photo), url = at?.url ?? null, entry = url ? s.entries.get(url) : undefined;
  useEffect(() => { if (!url) return; void photos.look(url); return () => photos.leave(url); }, [url]);
  const go = !!url && entry?.state === 'absent' && network;
  useEffect(() => { if (!go) return; const t = setTimeout(() => void photos.load(url!), open ? 0 : STEADY_MS); return () => clearTimeout(t); }, [go, url, open]);
  return {
    ...shown({ meta: !plane || (plane.lostAt != null && !known) ? 'none' : plane.metaStatus, url, entry, network }), host: at?.host ?? null,
    uri: entry?.state === 'ready' ? entry.uri : null,
    load: () => { if (url) void photos.load(url); },
    broken: () => { if (url) photos.broken(url); },
  };
}
export type Photo = ReturnType<typeof usePhoto>;
