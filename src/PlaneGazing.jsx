import { useEffect } from 'react';
import App from './App.jsx';
import { setSetting, store } from './store.js';
import { readConfig, readFlight, watchAircraft } from './api.js';
import { startScene } from './scene.js';
import { push } from './push.js';
import { standing } from '../core/place.js';
import { locate, nextDevicePlace, sceneKey } from './place.js';
import { anySignal } from '../core/signal.js';
import './index.css';

// Owns one scene per mount. React StrictMode and Fast Refresh remount it, so the abort
// signal tears the old scene down before it can keep polling or update the new overlay.
// The scene draws from where this device stands (place.js): when that changes, it starts again.
export default function PlaneGazing() {
  useEffect(() => {
    const controller = new AbortController();
    let scene = null, key = null, config = null, settings = null, standIn = null;
    store.set({ ready: false, error: null, feedError: null });

    function start() {
      const { settings: s, standIn: instead } = store.get();
      if (s === settings && instead === standIn) return; // the store changes many times a second, these seldom
      settings = s; standIn = instead;
      const c = standing(config, instead ? instead.place : s.place, s.eyeHeightM);
      store.set({ where: { ...c.where, nearHomeNm: config.nearHomeNm ?? config.radiusNm / 4 } });
      if (sceneKey(c) === key) return;
      key = sceneKey(c);
      scene?.abort();
      scene = new AbortController();
      const signal = anySignal([controller.signal, scene.signal]);
      store.set({ ready: false, feedError: null, selected: null, selectedHex: null, passes: [], sky: [] });
      startScene({
        config: c,
        signal,
        watchAircraft: (o) => watchAircraft({ ...o, place: c.query }),
        readFlight,
        isActive: () => !document.hidden,
      }).catch((error) => {
        if (signal.aborted) return;
        console.error(error);
        store.set({ error: error.message || String(error) });
      });
    }

    // A device that follows its own position looks again when it comes back to the front: one
    // reading, kept only when it is sure and has moved (place.js).
    function relocate() {
      const place = store.get().settings.place;
      if (document.hidden || place?.kind !== 'device') return;
      locate().then((fix) => {
        const next = nextDevicePlace(store.get().settings.place, fix);
        if (next && store.get().settings.place?.kind === 'device') setSetting('place', next);
      }, () => {}); // keeps the last good place
    }

    // Where home is, the elevation source and the map style come from the server (config.json).
    readConfig().then((c) => {
      if (controller.signal.aborted) return;
      config = c;
      store.set({ homeTimeZone: c.timeZone ?? null, exampleLocation: !!c.exampleLocation, simulated: !!c.simulated, station: c.exampleLocation ? null : { lat: c.location.lat, lon: c.location.lon } });
      push.start(c.push);
      start();
      const unsubscribe = store.subscribe(() => { if (!controller.signal.aborted) start(); });
      document.addEventListener('visibilitychange', relocate);
      controller.signal.addEventListener('abort', () => { unsubscribe(); document.removeEventListener('visibilitychange', relocate); }, { once: true });
      relocate();
    }).catch((error) => {
      if (controller.signal.aborted) return;
      console.error(error);
      push.unreachable();
      store.set({ error: error.message || String(error) });
    });
    return () => controller.abort();
  }, []);

  return (
    <>
      <div id="view">
        <canvas id="sky-gl" aria-hidden="true" />
        <canvas id="sky-hills" aria-hidden="true" />
        <div id="map" hidden />
        <canvas id="sky" role="img" aria-label="The sky from where you stand, with the planes in it" />
      </div>
      <div id="overlay"><App /></div>
    </>
  );
}
