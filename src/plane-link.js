// Opens the app at one plane: from a tap on an alert (src/sw.js), by address (`/?plane=4b1805`) or by
// message when the app was already open. The plane is selected as soon as it is there. The store
// says how it went, as `linked`: { hex, state: 'waiting' | 'shown' | 'gone' }.
import { actions, store } from './store.js';

const HEX = /^~?[0-9a-f]{6}$/i, WAIT_MS = 20000; // the first planes can take a few seconds after a quiet time

export function createPlaneLink({ store, actions, waitMs = WAIT_MS }) {
  let hex = null, before = null, timer = null;
  const done = (state) => { const was = hex; hex = null; clearTimeout(timer); store.set({ linked: state && { hex: was, state } }); };
  function look() {
    const s = store.get();
    if (!hex || !s.ready) return;
    if (s.selectedHex && s.selectedHex !== hex && s.selectedHex !== before) return done(null); // another one was picked meanwhile
    const want = hex;
    hex = null; // selecting changes the store, which calls this again
    const found = actions.select?.(want, { look: true });
    hex = want;
    if (found) { done('shown'); store.set({ panel: null }); }
  }
  store.subscribe(look);
  return function open(value) {
    if (typeof value !== 'string' || !HEX.test(value)) return;
    clearTimeout(timer);
    hex = value.toLowerCase();
    before = store.get().selectedHex;
    timer = setTimeout(() => done('gone'), waitMs);
    store.set({ linked: { hex, state: 'waiting' } });
    look();
  };
}

export function followLinks() {
  const open = createPlaneLink({ store, actions });
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'plane') open(e.data.hex); });
  const url = new URL(location.href), hex = url.searchParams.get('plane');
  if (hex === null) return;
  url.searchParams.delete('plane'); // a reload later should not look for it again
  history.replaceState(history.state, '', url);
  open(hex);
}
