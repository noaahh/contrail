// Mode-S Beast binary stream parser and on-demand TCP client (docs/station.md level 1).
// Format: 0x1a, type ('1' Mode-AC 2B, '2' Mode-S short 7B, '3' Mode-S long 14B),
// 6-byte 12 MHz big-endian timestamp, 1-byte signal level, payload. Every 0x1a after type is doubled.

const ESC = 0x1a;
const PAYLOAD_BYTES = { 0x31: 2, 0x32: 7, 0x33: 14 };

// Signal byte (0..255) to dBFS, one decimal, matching readsb: byte = sqrt(power) * 255.
export function beastByteToLevel(byte) {
  if (!(byte > 0)) return null;
  const db = Math.round(20 * Math.log10(byte / 255) * 10) / 10;
  return db === 0 ? 0 : db;
}

function bytesToHex(buf, start, end) {
  let out = '';
  for (let i = start; i < end; i++) out += buf[i].toString(16).padStart(2, '0');
  return out;
}

// Streaming Beast parser: handles arbitrary chunk splits and resynchronises after garbage or truncation.
// Calls onFrame({ type: '1'|'2'|'3', timestamp, signal, level, hex }) for each complete frame.
export function createBeastParser(onFrame) {
  const body = new Uint8Array(21); // max: 6 timestamp + 1 signal + 14 payload
  let state = 'sync'; // 'sync' | 'type' | 'body' | 'esc'
  let type = 0, need = 0, len = 0;

  function emit() {
    const hi = ((body[0] * 256 + body[1]) * 256 + body[2]) * 16777216;
    const lo = ((body[3] << 16) | (body[4] << 8) | body[5]) >>> 0;
    const signal = body[6];
    onFrame({
      type: String.fromCharCode(type),
      timestamp: hi + lo,
      signal,
      level: beastByteToLevel(signal),
      hex: bytesToHex(body, 7, need),
    });
    state = 'sync';
    len = 0;
  }

  function startFrame(t) {
    type = t;
    need = 7 + PAYLOAD_BYTES[t];
    len = 0;
    state = 'body';
  }

  return {
    reset() { state = 'sync'; len = 0; type = 0; need = 0; },
    push(chunk) {
      for (let i = 0; i < chunk.length; i++) {
        const b = chunk[i];
        if (state === 'sync') {
          if (b === ESC) state = 'type';
        } else if (state === 'type') {
          if (PAYLOAD_BYTES[b]) startFrame(b);
          else if (b !== ESC) state = 'sync';
        } else if (state === 'body') {
          if (b === ESC) { state = 'esc'; continue; }
          body[len++] = b;
          if (len === need) emit();
        } else { // 'esc'
          if (b === ESC) {
            body[len++] = ESC;
            if (len === need) emit();
            else state = 'body';
          } else if (PAYLOAD_BYTES[b]) {
            // Unescaped 0x1a followed by a valid type byte: resynchronise on the new frame.
            startFrame(b);
          } else {
            state = 'sync';
            len = 0;
          }
        }
      }
    },
  };
}

// TCP client for a Beast feed (tcp://host:port). Connects only while at least one listener is attached,
// reconnects with exponential backoff, and emits { t, hex, level } for Mode S frames (types 2 and 3).
export function createFrames({ url, minBackoffMs = 500, maxBackoffMs = 30000, now = Date.now }) {
  const parsed = new URL(url);
  const hostname = parsed.hostname, port = Number(parsed.port);
  const subscribers = new Set(); // { onFrame, onState }
  let state = 'idle'; // 'idle' | 'connecting' | 'open' | 'lost'
  let socket = null, timer = null, backoffMs = minBackoffMs, gen = 0, closed = false;

  function setState(next) {
    if (state === next) return;
    state = next;
    for (const s of subscribers) s.onState?.(next);
  }

  function disconnect() {
    gen++;
    clearTimeout(timer);
    timer = null;
    if (socket) {
      const s = socket;
      socket = null;
      try { s.end(); } catch {}
    }
    state = 'idle';
    backoffMs = minBackoffMs;
  }

  function connect() {
    if (closed || !subscribers.size) return;
    const myGen = ++gen;
    if (state === 'idle') setState('connecting');
    let arrivedAt = now();
    const parser = createBeastParser((f) => {
      if (myGen !== gen || f.type === '1') return; // Mode-AC has no aircraft address
      const frame = { t: arrivedAt, hex: f.hex, level: f.level };
      for (const s of subscribers) s.onFrame?.(frame);
    });

    let dropped = false;
    const onDrop = () => {
      if (dropped || myGen !== gen || closed) return;
      dropped = true;
      if (socket) { const s = socket; socket = null; try { s.end(); } catch {} }
      if (!subscribers.size) { state = 'idle'; return; }
      setState('lost');
      const wait = backoffMs;
      backoffMs = Math.min(backoffMs * 2, maxBackoffMs);
      timer = setTimeout(() => { timer = null; connect(); }, wait);
    };

    Bun.connect({
      hostname, port,
      socket: {
        open(s) {
          if (myGen !== gen || closed || !subscribers.size) { try { s.end(); } catch {} return; }
          socket = s;
          backoffMs = minBackoffMs;
          setState('open');
        },
        data(_s, chunk) {
          if (myGen !== gen) return;
          arrivedAt = now();
          parser.push(chunk);
        },
        close() { onDrop(); },
        error() { onDrop(); },
        connectError() { onDrop(); },
      },
    }).catch(() => onDrop());
  }

  return {
    subscribe(onFrame, onState) {
      const sub = { onFrame, onState };
      subscribers.add(sub);
      if (subscribers.size === 1) {
        connect();
      } else {
        onState?.(state === 'idle' ? 'connecting' : state);
      }
      return () => {
        subscribers.delete(sub);
        if (!subscribers.size) disconnect();
      };
    },
    state: () => (state === 'idle' ? 'connecting' : state),
    listeners: () => subscribers.size,
    close() {
      closed = true;
      subscribers.clear();
      disconnect();
    },
  };
}
