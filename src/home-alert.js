// A tapped alert (src/sw.js): the pass over home it was about, by the alert's id, by address
// (`/?alert=<id>`) or by message when the app was already open. The device may be anywhere by then,
// so the way outside is only shown at home; elsewhere the choice is yours. Where the device stands by
// setting is never changed: `standIn` in the store takes its place meanwhile.
//
// The store's `alert` is { id, state, pass, label, spottable }, pass as GET /api/alerts/:id gives it. state:
//   'checking'  asking the server, and where this device is if it may tell without a question
//   'offline'   the server does not answer
//   'ended'     the pass is over or unknown; pass null when nothing is known about it
//   'ask'       not at home, or no telling
//   'locating'  asking where this device is, the browser may ask back
//   'nowhere'   it could not say
//   'picking'   choosing the place on the map
//   'home'      Outside, on this pass
//   'preview'   the sky at home (or at a picked point) from elsewhere, no way outside
//   'looking'   waiting for the planes where the device is
//   'here'      this plane will be in the sky here too
//   'absent'    it will not
import { readAlert } from './api.js';
import { AT_HOME_M, placeFrom } from '../core/seen-place.js';
import { compatibleFlight } from '../core/sightings.js';
import { lastFix, locate, mayLocate } from './place.js';
import { CACHE, RECORD } from './push.js';
import { actions, store } from './store.js';

export const SNAPSHOT = '/push-alert'; // src/sw.js keeps the last tapped one there
const ID = /^[\w-]{1,64}$/, SAME_MS = 10 * 60000, LOCATE_MS = 6000, LOOK_MS = 20000;
const round = (v) => Math.round(v * 1e5) / 1e5;

// Whether a plane now (a pass row or the selected snapshot) is on the very pass of the alert: the
// same aircraft on the same flight about when it was expected. The aircraft alone would do for its next flight too.
export function samePass(pass, x, now = Date.now()) {
  return !!pass && !!x && compatibleFlight(pass, x) && now <= pass.endAt + SAME_MS
    && (!x.window || Math.abs(now + x.window.best * 1000 - pass.bestAt) <= SAME_MS);
}

// deps: for tests. kept(id): what this device knows by itself, { pass: as it came with the push, or
// null, minElev: deg from which its alerts count a plane as in sight, or null }.
export function createHomeAlert({ store, actions, readAlert, kept: known, mayLocate, locate, lastFix, now = Date.now, locateMs = LOCATE_MS, lookMs = LOOK_MS }) {
  let turn = 0, timer = null, chosen = false, settling = false, place = null, minElev = null;
  const alert = () => store.get().alert;
  const set = (more, rest = {}) => store.set({ ...rest, alert: { ...alert(), ...more } });
  const later = (ms, fn) => { clearTimeout(timer); const mine = turn; timer = setTimeout(() => { if (mine === turn) fn(); }, ms); };
  // The scene starts again within the store.set() this goes into (PlaneGazing.jsx); the passes until then are of another place.
  const stand = (at) => {
    chosen = false; settling = true; place = store.get().settings.place;
    queueMicrotask(() => { settling = false; follow(); });
    return { standIn: { place: at, minElev } };
  };

  // panel: what to open instead, 'tonight' for the timeline.
  function done(panel = null) {
    turn++;
    clearTimeout(timer);
    if (alert()) store.set({ alert: null, standIn: null, panel });
  }
  const atHome = () => placeFrom(lastFix(), store.get().station, now())?.kind === 'home';
  const home = () => set({ state: 'home', label: null }, { ...stand(null), panel: 'outside', menuSection: null });

  // Home is known once the config is here; without it the server has not answered either.
  const configured = () => new Promise((resolve, reject) => {
    let stop = () => {};
    const look = () => { const s = store.get(); if (s.station || s.exampleLocation) { stop(); resolve(); } else if (s.error) { stop(); reject(new Error(s.error)); } };
    stop = store.subscribe(look);
    look();
  });

  async function open(id) {
    if (typeof id !== 'string' || !ID.test(id)) return;
    const mine = ++turn, current = () => mine === turn;
    clearTimeout(timer);
    store.set({ alert: { id, state: 'checking', pass: null }, standIn: null, panel: null, menuSection: null, seenAt: null, picking: false });
    const { pass: kept = null, minElev: from = null } = await known(id).catch(() => ({}));
    if (!current()) return;
    minElev = from;
    if (kept) set({ pass: kept });
    let pass;
    try {
      pass = await readAlert(id);
      await configured();
    } catch (e) {
      if (current()) set({ state: e.status === 404 || kept?.endAt <= now() ? 'ended' : 'offline' });
      return;
    }
    if (!current()) return;
    if (pass.endAt <= now()) return set({ state: 'ended', pass });
    set({ pass });
    if (await mayLocate()) await Promise.race([locate(undefined, { maximumAge: 5000 }).catch(() => {}), new Promise((r) => { setTimeout(r, locateMs); })]);
    if (!current()) return;
    if (atHome()) home(); else set({ state: 'ask' });
  }

  // Waits for the plane in the sky at that place. picked: chosen on the map, so only to look at.
  function look(at, picked) {
    turn++;
    set({ state: 'looking', label: picked ? 'View from picked point' : null }, stand(at));
    later(lookMs, () => set({ state: 'absent' }));
    follow();
  }

  // With each change of the store: the plane selected once it is there, and the end of the pass.
  function follow() {
    const a = alert(), s = store.get();
    if (settling || !a?.pass || !['home', 'preview', 'looking', 'here'].includes(a.state)) return;
    if (s.standIn && s.settings.place !== place) return done(s.panel); // you chose where to stand yourself
    if (now() > a.pass.endAt && !s.passes.some((p) => samePass(a.pass, p, now()) && p.window)) return set({ state: 'ended' }, { standIn: null, panel: null });
    if (!s.ready) { chosen = false; return; }
    const row = s.passes.find((p) => samePass(a.pass, p, now()));
    if (row && !chosen) { chosen = true; actions.select?.(row.hex, { look: true }); }
    if (a.state === 'looking' && row?.window) { clearTimeout(timer); set(a.label ? { state: 'preview' } : { state: 'here' }); }
  }
  store.subscribe(follow);

  return {
    open, done, home, retry: () => open(alert()?.id),
    showHome: () => set({ state: 'preview', label: 'View from home' }, stand(null)),
    // From a tap: the browser may ask for the position.
    async checkHere() {
      const mine = ++turn;
      clearTimeout(timer);
      set({ state: 'locating' }, { standIn: null, panel: null });
      const fix = await locate(undefined, { maximumAge: 5000 }).catch(() => null);
      if (mine !== turn) return;
      if (atHome()) return home();
      // As sure as home is to be told from not home.
      if (!fix || fix.accuracy > AT_HOME_M) return set({ state: 'nowhere' });
      look({ kind: 'device', lat: round(fix.lat), lon: round(fix.lon), accuracy: fix.accuracy, at: now() }, false);
    },
    pickOnMap() { set({ state: 'picking' }, { picking: true, panel: null }); actions.setMode?.('overview'); },
    picked: (c) => look({ kind: 'picked', lat: round(c.lat), lon: round(c.lon) }, true),
    notPicked: () => set({ state: 'nowhere' }),
    find: () => store.set({ panel: 'outside', menuSection: null }),
  };
}

export const homeAlert = createHomeAlert({
  store, actions, readAlert, mayLocate, locate, lastFix,
  async kept(id) {
    const cache = await caches.open(CACHE), read = async (k) => (await cache.match(k))?.json();
    const pass = await read(SNAPSHOT), device = await read(RECORD);
    return { pass: pass?.id === id ? pass : null, minElev: device?.alerts?.minElev ?? null };
  },
});

export function followAlerts() {
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'alert') homeAlert.open(e.data.id); });
  const url = new URL(location.href), id = url.searchParams.get('alert');
  if (id === null) return;
  url.searchParams.delete('alert'); // a reload later should not bring it back
  history.replaceState(history.state, '', url);
  homeAlert.open(id);
}
