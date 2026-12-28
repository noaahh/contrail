import { actions } from '../store.js';
import { openArchive, openSky, openStation } from '../area.js';
import { useStore } from './hooks.js';
import { cx } from './bits.jsx';

// What there is to look at, always in the same corner: the sky, the map, what flew over, and where it all
// comes from.
export function AreaNav({ className }) {
  const at = useStore((s) => (s.area === 'sky' ? s.mode : s.area));
  const go = (mode) => () => { openSky(); actions.setMode?.(mode); };
  return (
    <nav aria-label="Contrail" className={cx('glass flex rounded-xl p-1', className)}>
      {[['home', 'Sky', go('home')], ['overview', 'Map', go('overview')], ['archive', 'Archive', openArchive], ['station', 'Station', () => at !== 'station' && openStation()]].map(([key, name, open]) => (
        <button key={key} type="button" aria-current={at === key ? 'page' : undefined} onClick={open}
          className="min-h-9 flex-1 rounded-lg px-2 text-sm text-soft hover:text-ink aria-[current=page]:bg-tint aria-[current=page]:font-medium aria-[current=page]:text-ink">{name}</button>
      ))}
    </nav>
  );
}
