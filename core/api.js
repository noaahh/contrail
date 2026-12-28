import { timeoutSignal } from './signal.js';

// The server's API, for any client. origin: where the server is, '' for the page's own.
export function apiUrl(path, origin = '') {
  if (!origin) return path;
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('The server address must be an HTTP or HTTPS URL without credentials.');
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('The server address must have no path, query, or fragment.');
  }
  return new URL(path, url).href;
}

const POLL_MS = 2000; // fallback: /api/aircraft is the server's cached snapshot, so this is cheap
const SILENT_MS = 35000; // the stream sends a ping every 15 s; nothing for this long means it stalled
const RETRY_STREAM_MS = 60000; // after falling back to polling, try the stream again this often

// place: { lat, lon } when away from home (src/place.js standing().query): the server watches it then.
const at = (place) => (place ? `?lat=${place.lat}&lon=${place.lon}` : '');

export function createApi(origin = '') {
  const url = (path) => apiUrl(path, origin);
  async function getJson(path, init) {
    const response = await fetch(url(path), { signal: timeoutSignal(10000), ...init });
    if (!response.ok) throw Object.assign(new Error(`${path} returned ${response.status}`), { status: response.status });
    return response.status === 204 ? null : response.json();
  }
  const send = (method, path, body) => getJson(path, {
    method, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const readAircraft = (place) => getJson(`/api/aircraft${at(place)}`);

  // Live aircraft for the scene: the server's event stream (/api/stream), or polling /api/aircraft
  // when the stream fails, stalls or never connects (a proxy that buffers it). Both stop while
  // isActive() is false and resume when onActiveChange(fn) => stop calls back. onData gets the full snapshot
  // ({ now, ac, sources, airports }), onError a failed poll or a lost stream.
  function watchAircraft({ signal, isActive, onData, onError, place = null, onActiveChange = () => () => {}, EventSource = globalThis.EventSource, read = () => readAircraft(place) }) {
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
    const unwatch = onActiveChange(resume);
    signal.addEventListener('abort', () => { clear(); unwatch(); }, { once: true });
    resume();
  }

  // The raw messages a receiver hears, as they come: of one aircraft, or a sample of all of them. onData gets
  // { now, src, state: 'connecting' | 'open' | 'lost' (the receiver), frames: [{ t, hex, level, icao }], skipped }.
  // Returns a function that stops it.
  function watchFrames({ hex, src, onData, onError, EventSource = globalThis.EventSource }) {
    const es = new EventSource(url(`/api/frames?${new URLSearchParams(Object.entries({ hex, src }).filter(([, v]) => v))}`));
    es.addEventListener('frames', (e) => onData(JSON.parse(e.data)));
    es.addEventListener('error', () => onError?.());
    return () => es.close();
  }

  return {
    watchAircraft, readAircraft, watchFrames,
    readConfig: () => getJson('/api/config'), // home, radius, map layers, airports
    readFlight: (hex) => getJson(`/api/flight/${encodeURIComponent(hex)}`), // photo, owner, manufacturer
    readHistory: (limit = 20, since = 0, until) =>
      getJson(`/api/history?limit=${limit}&since=${since}${Number.isFinite(until) ? `&until=${until}` : ''}`),
    readStats: () => getJson('/api/stats'), // counts per type, day and hour
    // The Station: every plane as each source has it, what the antenna heard where, how the sources did.
    readCompare: () => getJson('/api/compare'),
    readReception: (days) => getJson(`/api/reception?days=${days}`),
    readGround: (days) => getJson(`/api/reception/ground?days=${days}`), // the same on the ground: heat.js
    readHealth: (span) => getJson(`/api/health?span=${span}`),
    // The ways planes took, { since, until, src, hex, limit }, all optional; how much there is of them (before:
    // and of those older than that); and making room. The last two answer { tracks, more }: ask again while more.
    readTracks: (q = {}) => getJson(`/api/tracks?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null))}`, { signal: timeoutSignal(30000) }),
    readTrackHeat: ({ days, src }) => getJson(`/api/tracks/heat?${new URLSearchParams({ days, ...(src && { src }) })}`, { signal: timeoutSignal(30000) }), // heat.js
    readTrackUsage: (before) => getJson(`/api/tracks/usage${before ? `?before=${before}` : ''}`),
    compactTracks: (before) => send('POST', '/api/tracks/compact', { before }),
    deleteTracks: (before) => send('DELETE', `/api/tracks?before=${before}`),
    readPasses: () => getJson('/api/passes'), // upcoming passes over home
    readUpperAir: () => getJson('/api/upper-air'), // contrail forecast
    readPlaces: (codes) => getJson(`/api/places?codes=${(Array.isArray(codes) ? codes : String(codes).split(',')).map(encodeURIComponent).join(',')}`), // airport positions
    readSightings: () => getJson('/api/sightings'), // the logbook, every sighting
    putSighting: (s) => send('PUT', `/api/sightings/${encodeURIComponent(s.id)}`, s), // idempotent
    deleteSighting: (id) => send('DELETE', `/api/sightings/${encodeURIComponent(id)}`), // this one only
    deleteSightingPlace: (id) => send('DELETE', `/api/sightings/${encodeURIComponent(id)}/place`), // where you stood, for good
    importSeen: (list) => send('POST', '/api/seen', list), // a browser's logbook from before the server kept it
    readAlert: (id) => getJson(`/api/alerts/${encodeURIComponent(id)}`), // the pass an alert was about
    // This device's alerts (server/devices.js). A PUT changes what it names and keeps the rest.
    putDevice: (id, device) => send('PUT', `/api/devices/${encodeURIComponent(id)}`, device),
    deleteDevice: (id) => send('DELETE', `/api/devices/${encodeURIComponent(id)}`),
    readProfile: (hex) => getJson(`/api/profile/${encodeURIComponent(hex)}`), // its passes over home
  };
}
