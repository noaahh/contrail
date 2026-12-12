import { useEffect } from 'react';
import App from './App.jsx';
import { store } from './store.js';
import { readConfig, readFlight, watchAircraft } from './api.js';
import { startScene } from './scene.js';
import './index.css';

// Owns one scene per mount. React StrictMode and Fast Refresh remount it, so the abort
// signal tears the old scene down before it can keep polling or update the new overlay.
export default function PlaneGazing() {
  useEffect(() => {
    const controller = new AbortController();
    store.set({ ready: false, error: null, feedError: null });
    // Where home is, the elevation source and the map style come from the server (config.json).
    readConfig().then((config) => {
      if (controller.signal.aborted) return;
      store.set({ exampleLocation: !!config.exampleLocation });
      return startScene({
        config,
        signal: controller.signal,
        watchAircraft,
        readFlight,
        isActive: () => !document.hidden,
      });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      console.error(error);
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
