import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { actions, store } from '../store.js';
import { openStation, TABS } from '../area.js';
import { useStore } from '../ui/hooks.js';
import { AreaNav } from '../ui/AreaNav.jsx';
import { Compare } from './Compare.jsx';
import { Reception } from './Reception.jsx';
import { Health } from './Health.jsx';

const PAGES = { compare: Compare, reception: Reception, health: Health };

// Choose a plane here and it is the chosen one in the sky as well. One that sends no position is not in
// the sky, so it is only kept here (store `traced`).
export function choose(hex) {
  const inSky = hex && store.get().sky.some((p) => p.hex === hex);
  store.set({ traced: hex });
  if (inSky) actions.select?.(hex); else actions.deselect?.();
}

// Where the planes come from. A page of its own over the sky, which stops drawing meanwhile. Outside
// #overlay, so that its many changes do not have the scene look for room for labels (useOccupied).
export default function Station() {
  const tab = useStore((s) => s.tab), Page = PAGES[tab];
  useEffect(() => { store.set({ traced: store.get().selectedHex ?? store.get().traced }); }, []);
  if (!Page) return null; // on its way back to the sky
  return createPortal(
    <main className="sheet fixed inset-0 z-10 flex flex-col text-ink">
      <header className="flex items-center gap-6 px-6 pt-6 pb-4">
        <AreaNav className="w-[340px] shrink-0 border border-line" />
        <nav aria-label="Station" className="flex gap-1">
          {TABS.map((t) => (
            <button key={t.key} type="button" aria-current={t.key === tab ? 'page' : undefined} onClick={() => openStation(t.key)}
              className="min-h-11 border-b-2 border-transparent px-3 text-[15px] text-soft hover:text-ink aria-[current=page]:border-amber aria-[current=page]:text-ink">{t.name}</button>
          ))}
        </nav>
      </header>
      <Page />
    </main>, document.body);
}
