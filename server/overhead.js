// What is coming over home, worked out on the server with the browser's own tracker
// (core/tracker.js): for GET /api/passes and the alerts (server/alerts.js).
import { createTracker } from '../core/tracker.js';
import { sunPosition } from '../core/sun.js';
import { createHorizon, readGeoid } from './horizon.js';

const FRESH_MS = 15000; // an older position is no basis for sending someone outside

// aircraft(now): { ac (with routes and models), sources }. Nothing runs, and no elevation tile is
// fetched, until someone asks.
export function createOverhead({ config, aircraft, fetch }) {
  const { lat, lon, alt, altGiven, eyeHeightM } = config.location;
  let tracker = null, horizon = null, at = null;
  function open() {
    const geoid = readGeoid();
    tracker = createTracker({ location: { lat, lon, alt: altGiven ? alt : null, eyeHeightM }, blocked: config.blocked, geoid });
    horizon = createHorizon(config, { geoid, fetch, onReady: (h) => tracker.setHorizon(h.horizon, h.ground) });
  }

  return {
    // The passes at now as rows (store.passes in the web app), best view first. minElev: deg, what
    // counts as in sight, and so when a window opens.
    passes(now, minElev = config.history.minElevDeg) {
      if (!tracker) open();
      horizon.get();
      if (now !== at) {
        at = now;
        tracker.prune(now); // after a break: a turn is only measured between fixes that follow each other
        tracker.update(aircraft(now), now);
      }
      return tracker.look(now, { minElev, sunAlt: sunPosition(now, lat, lon).altitude }).passes;
    },
    // 'loading' | 'ready' | 'flat' (no elevation data) | 'none' (switched off), as in the browser.
    horizon: () => horizon?.state() ?? (config.elevation ? 'loading' : 'none'),
    ready: () => { if (!tracker) open(); return horizon.get(); },
    // Seen on at least two fixes, so it is known whether it is turning, and heard just now.
    settled(hex, now) {
      const p = tracker?.planes.get(hex);
      return p?.turn !== undefined && now - p.fix.t <= FRESH_MS;
    },
  };
}
