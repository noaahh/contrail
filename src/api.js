// The browser's side of the API (core/api.js). Same origin by default; set VITE_API_URL at build
// time to host the web app and the Bun server separately (the server then needs CORS_ORIGINS, see
// server/app.js).
import { apiUrl, createApi } from '../core/api.js';

const api = createApi(import.meta.env.VITE_API_URL);
export const {
  readConfig, readFlight, readHistory, readStats, readUpperAir, readPlaces, readSightings, putSighting, deleteSighting, deleteSightingPlace,
  readCompare, readReception, readGround, readHealth, watchFrames, readTracks, readTrackHeat, readTrackUsage, compactTracks, deleteTracks, importSeen, readProfile, readAlert, putDevice, deleteDevice,
} = api;
// For the service worker, which has no build settings of its own (src/push.js).
export const deviceUrl = (id) => apiUrl(`/api/devices/${encodeURIComponent(id)}`, import.meta.env.VITE_API_URL);

// The stream stops while the tab is hidden and starts again when it is back.
const onActiveChange = (fn) => {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
};
export const watchAircraft = (o) => api.watchAircraft({ onActiveChange, ...o });
