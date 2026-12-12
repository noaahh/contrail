// GET /api/stream: server-sent events instead of every browser polling /api/aircraft.
// Events: "snapshot" (aircraft and source status, at most once per minIntervalMs and only when
// it changed), "airports" (runways and weather, only when they changed) and "ping" (a heartbeat
// the browser can watch for a stalled connection; also keeps proxies from closing it).
// Gzip, when the browser accepts it, is one deflate stream per connection, flushed after every
// event, so each event arrives whole and later snapshots compress against earlier ones.
import { constants, createGzip } from 'node:zlib';

const enc = new TextEncoder();
const frame = (event, data) => `event: ${event}\ndata: ${data}\n\n`;
const MAX_BACKLOG = 32; // chunks queued for a client that stopped reading; it is dropped after that

// current(): { version, aircraft (JSON), airports (JSON) }, see server/view.js. onLeave: a browser left.
export function createStream({ current, minIntervalMs = 1000, heartbeatMs = 15000, onLeave }) {
  const clients = new Set();
  let lastPush = 0, timer = null, beat = null;

  function push() {
    timer = null;
    lastPush = Date.now();
    const snap = current();
    for (const c of clients) {
      if (c.version !== snap.version) { c.version = snap.version; c.send(frame('snapshot', snap.aircraft)); }
      if (c.airports !== snap.airports) { c.airports = snap.airports; c.send(frame('airports', snap.airports)); }
    }
  }

  function connect(req, headers) {
    const gzip = /\bgzip\b/.test(req.headers.get('accept-encoding') ?? '');
    let client;
    const body = new ReadableStream({
      start(controller) {
        const gz = gzip ? createGzip() : null;
        gz?.on('data', (chunk) => { try { controller.enqueue(new Uint8Array(chunk)); } catch {} });
        client = {
          send(text) {
            if (controller.desiredSize < -MAX_BACKLOG) return drop();
            if (gz) { gz.write(text); gz.flush(constants.Z_SYNC_FLUSH); } else controller.enqueue(enc.encode(text));
          },
          close() { gz?.destroy(); try { controller.close(); } catch {} },
        };
        const drop = () => { clients.delete(client); client.close(); if (!clients.size) stopBeat(); onLeave?.(); };
        clients.add(client);
        req.signal?.addEventListener('abort', drop, { once: true });
        client.send('retry: 3000\n\n'); // reconnect after 3 s, not the browser default
        const snap = current();
        Object.assign(client, { version: snap.version, airports: snap.airports });
        client.send(frame('airports', snap.airports));
        client.send(frame('snapshot', snap.aircraft));
        beat ??= setInterval(() => { for (const c of clients) c.send(frame('ping', Date.now())); }, heartbeatMs);
      },
      cancel() { clients.delete(client); client.close(); if (!clients.size) stopBeat(); onLeave?.(); },
    });
    headers.set('Content-Type', 'text/event-stream; charset=utf-8');
    // no-transform and X-Accel-Buffering: proxies (nginx, Cloudflare) must not buffer or recompress it.
    headers.set('Cache-Control', 'no-cache, no-transform');
    headers.set('X-Accel-Buffering', 'no');
    if (gzip) headers.set('Content-Encoding', 'gzip');
    return new Response(body, { headers });
  }

  const stopBeat = () => { clearInterval(beat); beat = null; };

  return {
    connect,
    clients: () => clients.size,
    // The feed changed: push now, or once minIntervalMs has passed since the last push.
    changed() {
      if (!clients.size) return stopBeat();
      if (timer) return;
      timer = setTimeout(push, Math.max(0, lastPush + minIntervalMs - Date.now()));
    },
    close() {
      clearTimeout(timer);
      timer = null;
      stopBeat();
      for (const c of clients) c.close();
      clients.clear();
    },
  };
}
