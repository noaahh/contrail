import { useState } from 'react';
import { X } from 'lucide-react';
import { setSetting, store } from '../store.js';
import { useStore } from './hooks.js';
import { Button } from './bits.jsx';

export function Landmarks() {
  const points = useStore((s) => s.settings.landmarks);
  const home = useStore((s) => s.where?.atHome);
  const [name, setName] = useState('');
  const [bearing, setBearing] = useState(() => String((store.get().view?.heading ?? 0) % 360));
  if (!home) return null;
  const save = (e) => {
    e.preventDefault();
    if (!name.trim() || !bearing) return;
    const rest = points.filter((p) => p.name !== name.trim() && p.bearing !== Number(bearing));
    setSetting('landmarks', [...rest, { name: name.trim(), bearing: Number(bearing) }]);
    setName('');
    setBearing('');
  };
  return (
    <details className="text-sm">
      <summary className="min-h-11 py-3 text-ink">Landmarks at home ({points.length})</summary>
      <p className="text-soft">Name something on your skyline for directions in Outside. The bearing starts at the centre of your sky view, clockwise from north. Saved only on this device.</p>
      <ul>{points.map((p) => (
        <li key={p.bearing} className="flex items-center justify-between gap-2 border-b border-line">
          <span className="break-all">{p.name} · {p.bearing}°</span>
          <button type="button" className="grid size-11 shrink-0 place-items-center" aria-label={`Remove ${p.name}`}
            onClick={() => setSetting('landmarks', points.filter((q) => q !== p))}><X className="size-4" /></button>
        </li>
      ))}</ul>
      <form className="mt-3 flex items-end gap-2" onSubmit={save}>
        <label className="min-w-0 flex-1">Landmark
          <input required className="mt-1 h-11 w-full rounded-lg bg-tint px-2 text-base" placeholder="the mast"
            value={name} onChange={(e) => setName(e.target.value)} maxLength={32} />
        </label>
        <label>Bearing °
          <input required className="mt-1 block h-11 w-20 rounded-lg bg-tint px-2 text-base" type="number" inputMode="numeric"
            min="0" max="359" value={bearing} onChange={(e) => setBearing(e.target.value)} />
        </label>
        <Button type="submit" disabled={!name.trim() || !bearing} variant="outline">Save</Button>
      </form>
    </details>
  );
}
