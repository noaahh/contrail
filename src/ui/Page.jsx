import { createPortal } from 'react-dom';
import { AreaNav } from './AreaNav.jsx';

// A page over the sky, which stops drawing meanwhile (store `covered`). Outside #overlay, so that its many
// changes do not have the scene look for room for its labels (useOccupied). beside: next to the navigation.
export const Page = ({ beside, children }) => createPortal(
  <main className="sheet fixed inset-0 z-10 flex flex-col text-ink">
    <header className="flex items-center gap-6 px-6 pt-6 pb-4"><AreaNav className="w-[340px] shrink-0 border border-line" />{beside}</header>
    {children}
  </main>, document.body);
