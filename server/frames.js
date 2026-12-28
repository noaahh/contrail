// GET /api/frames?hex=&src=: live server-sent events of raw Mode S frames from a receiver's
// Beast TCP feed (docs/station.md level 1). At most 4 events/s; for a single aircraft (`hex`)
// every accepted frame is sent, without `hex` a sample of at most 12 frames/s spread over kinds.
// Formats whose address is mixed into the parity (DF0/4/5/16/20/21) only count when the receiver's
// aircraft.json knows that address, so noise does not invent planes.
import { constants, createGzip } from 'node:zlib';
import { decode } from '../core/mode-s.js';

const enc = new TextEncoder();
const sse = (event, data) => `event: ${event}\ndata: ${data}\n\n`;
const MAX_BACKLOG = 32;     // chunks queued for a client that stopped reading
const MAX_QUEUE = 256;      // bounded frame buffer for single-aircraft mode
const MAX_PER_KIND = 4;     // bounded per-kind bucket per flush window in sample mode
const SAMPLE_PER_SEC = 12;
const SAMPLE_PER_FLUSH = 3; // 4 flushes/s * 3 = 12/s steady rate
const ICAO_HEX = /^[0-9a-f]{6}$/;

// sources: array of source objects (with can.frames and frames client).
// known(sourceId): returns Set of lowercase ICAO hexes currently in that source's aircraft.json.
export function createFramesStream({ sources, known, flushMs = 250, heartbeatMs = 15000 }) {
  const clients = new Set();
  let beat = null;

  const stopBeat = () => { clearInterval(beat); beat = null; };
  const startBeat = () => {
    beat ??= setInterval(() => {
      const msg = sse('ping', Date.now());
      for (const c of clients) c.send(msg);
    }, heartbeatMs);
  };

  function pickSource(srcId) {
    const withFrames = sources.filter((s) => s.can?.frames && s.frames);
    if (srcId) return withFrames.find((s) => s.id === srcId) ?? null;
    return withFrames[0] ?? null;
  }

  function connect(req, headers, url) {
    const srcParam = url.searchParams.get('src')?.trim() || '';
    const hexParam = url.searchParams.get('hex')?.trim().toLowerCase() || '';
    const source = pickSource(srcParam);
    if (!source) {
      headers.set('Content-Type', 'text/plain; charset=utf-8');
      const msg = srcParam ? `source "${srcParam}" does not provide raw frames` : 'no source is configured with a raw frames feed';
      return new Response(msg, { status: 404, headers });
    }
    if (hexParam && !ICAO_HEX.test(hexParam)) {
      headers.set('Content-Type', 'text/plain; charset=utf-8');
      return new Response('bad aircraft address', { status: 400, headers });
    }

    const gzip = /\bgzip\b/.test(req.headers.get('accept-encoding') ?? '');
    let client;

    const body = new ReadableStream({
      start(controller) {
        const gz = gzip ? createGzip() : null;
        gz?.on('data', (chunk) => { try { controller.enqueue(new Uint8Array(chunk)); } catch {} });

        let unsub = null, timer = null, closed = false;
        let state = source.frames.state(), stateDirty = false;
        let lastFlush = 0, skipped = 0;

        // Single-aircraft queue vs sample-mode per-kind buckets.
        const queue = [];
        const byKind = new Map();
        const recent = []; // timestamps of emitted frames in last 1000 ms (sample mode)
        let kindCursor = 0;

        function drop() {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          timer = null;
          unsub?.();
          unsub = null;
          clients.delete(client);
          if (!clients.size) stopBeat();
          gz?.destroy();
          try { controller.close(); } catch {}
        }

        function send(text) {
          if (closed) return;
          if (controller.desiredSize < -MAX_BACKLOG) return drop();
          if (gz) { gz.write(text); gz.flush(constants.Z_SYNC_FLUSH); }
          else controller.enqueue(enc.encode(text));
        }

        function flush() {
          timer = null;
          if (closed) return;
          const now = Date.now();
          let out = [];

          if (hexParam) {
            out = queue.splice(0, queue.length);
          } else {
            // Prune sliding 1 s window to guarantee at most SAMPLE_PER_SEC frames/s.
            while (recent.length && recent[0] <= now - 1000) recent.shift();
            const left = Math.max(0, SAMPLE_PER_SEC - recent.length);
            let total = 0;
            for (const list of byKind.values()) total += list.length;

            if (total > 0 && left > 0) {
              const cap = total > SAMPLE_PER_SEC ? Math.min(left, SAMPLE_PER_FLUSH) : Math.min(left, total);
              const kinds = [...byKind.keys()];
              let idx = kinds.length ? kindCursor % kinds.length : 0;
              while (out.length < cap) {
                let picked = false;
                for (let step = 0; step < kinds.length && out.length < cap; step++) {
                  const k = kinds[(idx + step) % kinds.length];
                  const list = byKind.get(k);
                  if (list?.length) {
                    out.push(list.shift());
                    idx = (idx + step + 1) % kinds.length;
                    picked = true;
                    break;
                  }
                }
                if (!picked) break;
              }
              kindCursor = idx;
              out.sort((a, b) => a.t - b.t);
              for (let i = 0; i < out.length; i++) recent.push(now);
            }
            for (const list of byKind.values()) skipped += list.length;
            byKind.clear();
          }

          if (!out.length && !stateDirty && skipped === 0) return;
          lastFlush = now;
          stateDirty = false;
          const payload = { now, src: source.id, state, frames: out, skipped };
          skipped = 0;
          send(sse('frames', JSON.stringify(payload)));
        }

        function schedule() {
          if (closed || timer) return;
          const wait = Math.max(0, lastFlush + flushMs - Date.now());
          timer = setTimeout(flush, wait);
        }

        function onFrame(raw) {
          if (closed) return;
          const d = decode(raw.hex);
          if (!d || d.parity === 'bad' || !d.icao) return;
          if (d.parity === 'address' && !known(source.id).has(d.icao)) return;

          const item = { t: raw.t, hex: d.hex, level: raw.level, icao: d.icao };
          if (hexParam) {
            if (d.icao !== hexParam) return;
            if (queue.length >= MAX_QUEUE) { queue.shift(); skipped++; }
            queue.push(item);
          } else {
            let list = byKind.get(d.kind);
            if (!list) byKind.set(d.kind, list = []);
            if (list.length >= MAX_PER_KIND) skipped++;
            else list.push(item);
          }
          schedule();
        }

        function onState(next) {
          if (closed || state === next) return;
          state = next;
          stateDirty = true;
          schedule();
        }

        client = { send, close: drop };
        clients.add(client);
        req.signal?.addEventListener('abort', drop, { once: true });
        send('retry: 3000\n\n');
        unsub = source.frames.subscribe(onFrame, onState);
        state = source.frames.state();
        lastFlush = Date.now();
        send(sse('frames', JSON.stringify({ now: lastFlush, src: source.id, state, frames: [], skipped: 0 })));
        startBeat();
      },
      cancel() { client?.close(); },
    });

    headers.set('Content-Type', 'text/event-stream; charset=utf-8');
    headers.set('Cache-Control', 'no-cache, no-transform');
    headers.set('X-Accel-Buffering', 'no');
    if (gzip) headers.set('Content-Encoding', 'gzip');
    return new Response(body, { headers });
  }

  return {
    connect,
    clients: () => clients.size,
    close() {
      stopBeat();
      for (const c of [...clients]) c.close();
      clients.clear();
    },
  };
}
