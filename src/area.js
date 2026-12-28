// Which part of the web app is open: the sky (with its map), the Archive of passes, or the Station, the
// pages about where the data comes from. It is in the address (#archive, #station/health), so a tab left open there comes back there
// after a reload, and Back works.
import { store } from './store.js';

export const TABS = [
  { key: 'health', name: 'Health' }, // first: the only one with something to say without a receiver of your own
  { key: 'reception', name: 'Reception' },
  { key: 'signal', name: 'Signal' },
  { key: 'storage', name: 'Storage' },
];

export function areaOf(hash) {
  const [area, tab] = hash.replace(/^#/, '').split('/');
  return area === 'archive' ? { area, tab: null } : area === 'station' ? { area, tab: TABS.some((t) => t.key === tab) ? tab : TABS[0].key } : { area: 'sky', tab: null };
}
export const openStation = (tab = store.get().lastTab ?? TABS[0].key) => { location.hash = `station/${tab}`; };
export const openArchive = () => { location.hash = 'archive'; };
export function openSky() {
  if (store.get().area === 'sky') return;
  history.pushState(history.state, '', location.pathname + location.search);
  follow();
}

function follow() {
  const next = areaOf(location.hash);
  store.set({ ...next, ...(next.tab && { lastTab: next.tab }), ...(next.area !== 'sky' && { panel: null, menuSection: null }) });
}
export function watchArea() {
  follow();
  addEventListener('hashchange', follow);
  addEventListener('popstate', follow);
  return () => { removeEventListener('hashchange', follow); removeEventListener('popstate', follow); };
}
