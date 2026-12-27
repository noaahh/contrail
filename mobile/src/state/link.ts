import { linkOf } from '../lib/alert';
import { onLink } from './platform';

// A link that opened the app waits here until there is a sky to show it in. id null: no pass to go by.
let waiting: { id: string | null } | null = null;
const subs = new Set<() => void>();
onLink((url) => { const id = linkOf(url); if (id === undefined) return; waiting = { id }; subs.forEach((fn) => fn()); });
export const links = {
  take() { const w = waiting; waiting = null; return w; },
  subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
};
