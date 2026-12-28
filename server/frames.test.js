import { describe, expect, test } from 'bun:test';
import { constants, gunzipSync } from 'node:zlib';
import { decode } from '../core/mode-s.js';
import {
  encodeAllCall, encodeAltitude, encodeIdentity, encodePosition, encodeSquawk, encodeVelocity,
} from '../bench/frames.js';
import { createBeastServer } from '../bench/receiver.js';
import { createApp } from './app.js';
import { createFrames } from './beast.js';
import { validateConfig } from './config.js';
import { openStore } from './store.js';

const HOME = { lat: 47.3779, lon: 8.5403, alt: 408 };

async function readSse(res, want, { gzip = false, ms = 3000 } = {}) {
  const reader = res.body.getReader();
  let raw = Buffer.alloc(0);
  const end = Date.now() + ms;
  for (;;) {
    const text = gzip ? gunzipSync(raw, { finishFlush: constants.Z_SYNC_FLUSH }).toString() : raw.toString();
    const events = text.split('\n\n').slice(0, -1).map((block) =>
      Object.fromEntries(block.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)])));
    if (events.length >= want || Date.now() > end) { reader.cancel(); return events; }
    const { value, done } = await Promise.race([reader.read(), Bun.sleep(Math.max(1, end - Date.now())).then(() => ({ done: true }))]);
    if (done) { reader.cancel(); return events; }
    raw = Buffer.concat([raw, value]);
  }
}

const waitFor = async (fn, ms = 2000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(10)) if (fn()) return;
  throw new Error('timed out');
};

function makeApp({ beastPort, aircraft = [], reception = [], pubPull, heartbeatMs = 60000, framesFlushMs = 50 } = {}) {
  const sources = [];
  if (beastPort != null) {
    const frames = createFrames({ url: `tcp://127.0.0.1:${beastPort}`, minBackoffMs: 40 });
    sources.push({
      id: 'garden', kind: 'readsb', own: true, intervalMs: 60000, whenIdle: 'poll',
      can: { frames: true, reception: true, stats: false },
      frames,
      pull: async () => ({
        aircraft: aircraft.map((a) => ({ pos_at: Date.now(), src: 'garden', ...a })),
        reception: reception.map((r) => ({ heardAt: Date.now(), posAt: null, level: -15, messages: 1, via: 'mode_s', callsign: null, ...r })),
      }),
    });
  }
  if (pubPull) {
    sources.push({
      id: 'adsb.lol', kind: 'adsb-api', own: false, intervalMs: 25, whenIdle: 'pause',
      can: { frames: false, reception: false, stats: false },
      pull: pubPull,
    });
  }
  const app = createApp(validateConfig({ location: HOME, airports: [], lookup: { url: null } }), {
    store: openStore(null), sources, heartbeatMs, framesFlushMs,
  });
  const get = (path, init = {}) => app.handle(new Request(`http://x${path}`, init));
  return { app, get };
}

describe('GET /api/frames', () => {
  test('returns 404 with a plain message when no source has frames or src is unknown, and 400 on bad hex', async () => {
    const { app, get } = makeApp({ pubPull: async () => ({ aircraft: [] }) });
    const res = await get('/api/frames');
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/text\/plain/);
    expect(await res.text()).toMatch(/frames/);
    await app.stop();

    const server = createBeastServer({ port: 0 });
    const withSrc = makeApp({ beastPort: server.port });
    try {
      const badSrc = await withSrc.get('/api/frames?src=other');
      expect(badSrc.status).toBe(404);
      expect(await badSrc.text()).toMatch(/other/);

      const badHex = await withSrc.get('/api/frames?hex=not-hex');
      expect(badHex.status).toBe(400);
    } finally {
      await withSrc.app.stop();
      server.stop();
    }
  });

  test('hex filter sends all frames for that aircraft, verifies address-parity against aircraft.json, and closes TCP on leave', async () => {
    const server = createBeastServer({ port: 0 });
    const p1 = { hex: '4b1805', lat: 47.4, lon: 8.5, alt_baro: 30000, gs: 420, track: 90, flight: 'SWR8    ', squawk: '1000' };
    const p2 = { hex: '4840d6', lat: 47.5, lon: 8.6, alt_baro: 36000, gs: 450, track: 180, flight: 'KLM1023 ', squawk: '2000' };
    const ghost = { hex: 'dead01', alt_baro: 25000, squawk: '7000' }; // not in aircraft.json
    const { app, get } = makeApp({
      beastPort: server.port,
      aircraft: [p1],
      reception: [{ hex: p1.hex }],
      heartbeatMs: 150,
      framesFlushMs: 40,
    });
    try {
      await app.feed.refresh();
      const abort = new AbortController();
      const res = await get(`/api/frames?hex=${p1.hex}`, { signal: abort.signal });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe('no-cache, no-transform');
      expect(res.headers.get('x-accel-buffering')).toBe('no');

      await waitFor(() => server.clients() === 1);
      const now = Date.now();
      // Corrupted DF17 for p1 (bad CRC -> dropped)
      const badCrc = encodeIdentity(p1);
      badCrc[13] ^= 1;
      server.send([
        { bytes: encodeIdentity(p1), t: now, level: -14.2 },
        { bytes: encodeAltitude(p1), t: now + 5, level: -14.5 },     // DF4 address-parity, known -> accepted
        { bytes: encodeSquawk(p1), t: now + 10, level: -14.8 },      // DF5 address-parity, known -> accepted
        { bytes: encodeIdentity(p2), t: now + 12, level: -12.0 },    // other plane -> filtered out
        { bytes: encodeAltitude(ghost), t: now + 15, level: -16.0 }, // unknown DF4 -> dropped
        { bytes: badCrc, t: now + 18, level: -14.0 },                // bad CRC -> dropped
      ]);

      const events = await readSse(res, 4);
      abort.abort();
      await waitFor(() => server.clients() === 0);

      expect(events[0]).toEqual({ retry: '3000' });
      const framesEvents = events.filter((e) => e.event === 'frames').map((e) => JSON.parse(e.data));
      const allFrames = framesEvents.flatMap((e) => e.frames);
      expect(allFrames.length).toBe(3);
      expect(allFrames.every((f) => f.icao === p1.hex)).toBe(true);
      expect(allFrames.map((f) => decode(f.hex).kind)).toEqual(['identity', 'altitude', 'squawk']);
      expect(framesEvents[0].src).toBe('garden');
      expect(['connecting', 'open']).toContain(framesEvents[0].state);
      expect(events.some((e) => e.event === 'ping')).toBe(true);
    } finally {
      await app.stop();
      server.stop();
    }
  });

  test('sample mode caps at 12 frames/s, spreads over kinds, reports skipped, and drops unknown address-parity noise', async () => {
    const server = createBeastServer({ port: 0 });
    const p1 = { hex: '4b1805', lat: 47.4, lon: 8.5, alt_baro: 30000, gs: 420, track: 90, flight: 'SWR8    ', squawk: '1000' };
    const ghost = { hex: 'dead02', alt_baro: 25000, squawk: '7000' };
    const { app, get } = makeApp({
      beastPort: server.port,
      aircraft: [p1],
      reception: [{ hex: p1.hex }],
      framesFlushMs: 250,
    });
    try {
      await app.feed.refresh();
      const abort = new AbortController();
      const res = await get('/api/frames', { signal: abort.signal, headers: { 'Accept-Encoding': 'gzip' } });
      expect(res.headers.get('content-encoding')).toBe('gzip');
      await waitFor(() => server.clients() === 1);

      // Push a heavy burst across 6 different kinds + unknown DF4 noise over ~600 ms
      const sendBurst = (t) => {
        const batch = [];
        for (let i = 0; i < 10; i++) {
          batch.push({ bytes: encodePosition(p1, i % 2 === 1), t: t + i, level: -12 });
          batch.push({ bytes: encodeVelocity(p1), t: t + i, level: -12 });
          batch.push({ bytes: encodeIdentity(p1), t: t + i, level: -12 });
          batch.push({ bytes: encodeAllCall(p1), t: t + i, level: -12 });
          batch.push({ bytes: encodeAltitude(p1), t: t + i, level: -12 });
          batch.push({ bytes: encodeSquawk(p1), t: t + i, level: -12 });
          batch.push({ bytes: encodeAltitude(ghost), t: t + i, level: -12 }); // must be ignored
        }
        server.send(batch);
      };
      sendBurst(Date.now());
      setTimeout(() => sendBurst(Date.now()), 260);
      setTimeout(() => sendBurst(Date.now()), 520);

      // retry + initial frames + 3 flushes = 5 events
      const events = await readSse(res, 5, { gzip: true, ms: 1500 });
      abort.abort();
      await waitFor(() => server.clients() === 0);

      const framePayloads = events.filter((e) => e.event === 'frames').map((e) => JSON.parse(e.data));
      const delivered = framePayloads.flatMap((p) => p.frames);
      const totalSkipped = framePayloads.reduce((s, p) => s + p.skipped, 0);

      expect(delivered.length).toBeGreaterThan(0);
      expect(delivered.length).toBeLessThanOrEqual(12);
      expect(totalSkipped).toBeGreaterThan(50);
      expect(delivered.every((f) => f.icao === p1.hex)).toBe(true); // ghost never leaked in
      // Spread over multiple kinds (not all position)
      const kinds = new Set(delivered.map((f) => decode(f.hex).kind));
      expect(kinds.size).toBeGreaterThanOrEqual(4);
    } finally {
      await app.stop();
      server.stop();
    }
  });

  test('/api/frames does not count as looking and does not wake a paused public source', async () => {
    const server = createBeastServer({ port: 0 });
    let pubPulls = 0;
    const { app, get } = makeApp({
      beastPort: server.port,
      pubPull: async () => (pubPulls++, { aircraft: [] }),
    });
    try {
      app.start();
      const abort = new AbortController();
      const res = await get('/api/frames', { signal: abort.signal });
      expect(res.status).toBe(200);
      await Bun.sleep(150);
      expect(pubPulls).toBe(0);
      abort.abort();
    } finally {
      await app.stop();
      server.stop();
    }
  });
});
