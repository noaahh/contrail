import { useEffect } from 'react';
import { actions, store } from '../store.js';
import { openStation, TABS } from '../area.js';
import { useStore } from '../ui/hooks.js';
import { Page } from '../ui/Page.jsx';
import { Compare } from './Compare.jsx';
import { Reception } from './Reception.jsx';
import { Signal } from './Signal.jsx';
import { Health } from './Health.jsx';
import { Storage } from './Storage.jsx';

const PAGES = { compare: Compare, reception: Reception, signal: Signal, health: Health, storage: Storage };

// Choose a plane here and it is the chosen one on the map as well. One that sends no position is not in
// the sky, so it is only kept here (store `traced`).
export function choose(hex) {
  const inSky = hex && store.get().sky.some((p) => p.hex === hex);
  store.set({ traced: hex });
  if (inSky) actions.select?.(hex); else actions.deselect?.();
}

// Where the planes come from.
export default function Station() {
  const tab = useStore((s) => s.tab), Tab = PAGES[tab];
  useEffect(() => { store.set({ traced: store.get().selectedHex ?? store.get().traced }); }, []);
  if (!Tab) return null; // on its way elsewhere
  return (
    <Page beside={
      <nav aria-label="Station" className="flex gap-1">
        {TABS.map((t) => (
          <button key={t.key} type="button" aria-current={t.key === tab ? 'page' : undefined} onClick={() => openStation(t.key)}
            className="min-h-11 border-b-2 border-transparent px-3 text-[15px] text-soft hover:text-ink aria-[current=page]:border-amber aria-[current=page]:text-ink">{t.name}</button>
        ))}
      </nav>}>
      <Tab />
    </Page>
  );
}
