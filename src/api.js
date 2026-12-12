import { timeoutSignal } from './signal.js';

// The aircraft server. Same origin by default; set VITE_API_URL at build time to host the
// web app and the Bun server separately (the server then needs CORS_ORIGINS, see server/app.js).
export function apiUrl(path, origin = '') {
  if (!origin) return path;
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('VITE_API_URL must be an HTTP or HTTPS URL without credentials.');
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('VITE_API_URL must be the server origin, without a path, query, or fragment.');
  }
  return new URL(path, url).href;
}

const url = (path) => apiUrl(path, import.meta.env.VITE_API_URL);

async function getJson(path, init) {
  const response = await fetch(url(path), { signal: timeoutSignal(10000), ...init });
  if (!response.ok) throw Object.assign(new Error(`${path} returned ${response.status}`), { status: response.status });
  return response.status === 204 ? null : response.json();
}
const send = (method, path, body) => getJson(path, {
  method, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
});

// place: { lat, lon } when away from home (place.js standing().query): the server watches it then.
const at = (place) => (place ? `?lat=${place.lat}&lon=${place.lon}` : '');
export const readAircraft = (place) => getJson(`/api/aircraft${at(place)}`);
export const readConfig = () => getJson('/api/config'); // home, radius, map layers, airports
export const readFlight = (hex) => getJson(`/api/flight/${encodeURIComponent(hex)}`); // photo, owner, manufacturer
export const readHistory = (limit = 20, since = 0, until) =>
  getJson(`/api/history?limit=${limit}&since=${since}${Number.isFinite(until) ? `&until=${until}` : ''}`);
export const readStats = () => getJson('/api/stats'); // counts per type, day and hour
export const readSightings = () => getJson('/api/sightings'); // the logbook, every sighting
export const putSighting = (s) => send('PUT', `/api/sightings/${encodeURIComponent(s.id)}`, s); // idempotent
export const deleteSighting = (id) => send('DELETE', `/api/sightings/${encodeURIComponent(id)}`); // this one only
export const importSeen = (list) => send('POST', '/api/seen', list); // a logbook from before, in localStorage
export const readProfile = (hex) => getJson(`/api/profile/${encodeURIComponent(hex)}`); // its passes over home

const POLL_MS = 2000; // fallback: /api/aircraft is the server's cached snapshot, so this is cheap
const SILENT_MS = 35000; // the stream sends a ping every 15 s; nothing for this long means it stalled
const RETRY_STREAM_MS = 60000; // after falling back to polling, try the stream again this often

// Live aircraft for the scene: the server's event stream (/api/stream), or polling /api/aircraft
// when the stream fails, stalls or never connects (a proxy that buffers it). Both stop while
// isActive() is false (hidden tab) and resume on visibilitychange. onData gets the full snapshot
// ({ now, ac, sources, airports }), onError a failed poll or a lost stream.
export function watchAircraft({ signal, isActive, onData, onError, place = null, EventSource = globalThis.EventSource, read = () => readAircraft(place) }) {
  let es = null, timer = null, watchdog = null, mode = EventSource ? 'stream' : 'poll', retryAt = 0, last = { airports: [] };
  const clear = () => {
    es?.close(); es = null;
    clearTimeout(timer); clearTimeout(watchdog); timer = watchdog = null;
  };
  const fallBack = (why) => {
    console.warn(`aircraft stream ${why}, polling instead`);
    clear();
    mode = 'poll';
    retryAt = Date.now() + RETRY_STREAM_MS;
    poll();
  };
  const alive = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => fallBack('silent'), SILENT_MS);
  };

  function stream() {
    es = new EventSource(url(`/api/stream${at(place)}`));
    alive();
    let opened = false;
    es.addEventListener('open', () => { opened = true; });
    es.addEventListener('ping', alive);
    es.addEventListener('airports', (e) => { alive(); last = { ...last, airports: JSON.parse(e.data) }; });
    es.addEventListener('snapshot', (e) => { alive(); last = { ...last, ...JSON.parse(e.data) }; onData(last); });
    // A dropped connection reconnects by itself (CONNECTING); a refused one (CLOSED) does not.
    es.addEventListener('error', () => {
      if (es.readyState === 2 || !opened) fallBack(opened ? 'closed' : 'unavailable');
      else onError?.(new Error('stream interrupted, reconnecting'));
    });
  }

  async function poll() {
    timer = null;
    if (signal.aborted || !isActive()) return;
    if (EventSource && Date.now() >= retryAt) { mode = 'stream'; return stream(); }
    try {
      const next = await read();
      if (signal.aborted || mode !== 'poll') return;
      last = next;
      onData(next);
    } catch (e) {
      if (signal.aborted) return;
      onError?.(e);
    }
    if (mode === 'poll' && isActive() && !timer) timer = setTimeout(poll, POLL_MS);
  }

  const resume = () => {
    clear();
    if (signal.aborted || !isActive()) return;
    if (mode === 'stream') stream(); else poll();
  };
  globalThis.document?.addEventListener('visibilitychange', resume);
  signal.addEventListener('abort', () => { clear(); globalThis.document?.removeEventListener('visibilitychange', resume); }, { once: true });
  resume();
}
