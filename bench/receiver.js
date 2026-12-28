// A receiver that does not exist, for building what needs one (docs/station.md). It answers like a
// Raspberry Pi running readsb (HTTP aircraft.json/stats.json and TCP Beast binary frames), and next
// to that like a public API that has the same planes.
//   bun bench/receiver.js [--port 8099] [--beast 8100] [--from made-up] [--count 80] [--seed 1] [--hills 0]
//                         --from live [--url http://localhost:5173]     the planes a running Contrail sees
//                         --from recording --file bench/recordings/feed.jsonl
// Then, in another terminal, a Contrail of its own on it (server/config.js):
//   SIMULATE=http://localhost:8099 PORT=5174 bun start
// Home comes from config.json. It only listens on this machine: what it hears gives home away.
import { NM } from '../core/geo.js';
import { loadConfig } from '../server/config.js';
import { createHorizon, readGeoid } from '../server/horizon.js';
import { createAntenna, publicView } from './antenna.js';
import { encodeBeast } from './frames.js';
import { createPlanes } from './planes.js';

export function handler({ antenna, planes, geoid, now = Date.now }) {
  return (req) => {
    const path = new URL(req.url).pathname, t = now();
    if (path === '/data/aircraft.json') return Response.json(antenna.aircraft(t));
    if (path === '/data/stats.json') return Response.json(antenna.stats(t));
    if (path === '/data/receiver.json') return Response.json({ version: 'contrail-simulated', refresh: 1000, simulated: true });
    const [, lat, lon, nm] = /^\/v2\/point\/(-?[\d.]+)\/(-?[\d.]+)\/(\d+)$/.exec(path) ?? [];
    if (nm) return Response.json(publicView(planes.at(t), t, { lat: +lat, lon: +lon, radiusM: nm * NM }, geoid));
    return new Response('not here', { status: 404 });
  };
}

const SLICE_MS = 50; // frames within a tick are paced out in 50 ms bursts

// Beast binary TCP server on 127.0.0.1. Broadcasts encoded frames to every connected client.
export function createBeastServer({ port = 0, hostname = '127.0.0.1' } = {}) {
  const clients = new Set(), timers = new Set();
  const listener = Bun.listen({
    hostname, port,
    socket: {
      open(s) { clients.add(s); },
      close(s) { clients.delete(s); },
      error(s) { clients.delete(s); try { s.end(); } catch {} },
      data() {},
    },
  });

  function send(frames) {
    if (!clients.size || !frames.length) return;
    const chunks = frames.map((f) => encodeBeast(f.bytes, f.t, f.level));
    const total = chunks.reduce((s, c) => s + c.length, 0);
    const out = new Uint8Array(total);
    for (let i = 0, off = 0; i < chunks.length; off += chunks[i++].length) out.set(chunks[i], off);
    for (const s of clients) {
      try { s.write(out); } catch { clients.delete(s); try { s.end(); } catch {} }
    }
  }

  // Spread a second's worth of frames across the second according to each frame's `t`.
  function schedule(frames, now = Date.now()) {
    if (!clients.size || !frames.length) return;
    const buckets = new Map();
    for (const f of frames) {
      const delay = Math.max(0, Math.floor((f.t - now) / SLICE_MS) * SLICE_MS);
      let list = buckets.get(delay);
      if (!list) buckets.set(delay, list = []);
      list.push(f);
    }
    for (const [delay, list] of buckets) {
      if (delay === 0) { send(list); continue; }
      const id = setTimeout(() => { timers.delete(id); send(list); }, delay);
      timers.add(id);
    }
  }

  return {
    port: listener.port,
    clients: () => clients.size,
    send, schedule,
    stop() {
      for (const id of timers) clearTimeout(id);
      timers.clear();
      for (const s of clients) try { s.end(); } catch {}
      clients.clear();
      listener.stop(true);
    },
  };
}

if (import.meta.main) {
  const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
    .map((a) => a.trim().split(/\s+/)).map(([k, v]) => [k, v ?? true]));
  const config = loadConfig({ ...process.env, SIMULATE: '' }), geoid = readGeoid();
  const planes = createPlanes({ from: args.from, url: args.url ?? 'http://localhost:5173', file: args.file ?? 'bench/recordings/feed.jsonl',
    location: config.location, radiusNm: config.radiusNm, count: +(args.count ?? 80), seed: +(args.seed ?? 1) });
  const antenna = createAntenna({ location: config.location, blocked: config.blocked, geoid, seed: +(args.seed ?? 1) });
  // The real hills around home, from the server's copy when it has one.
  if (args.hills !== '0') createHorizon(config, { geoid, onReady: ({ horizon, ground }) => { antenna.stand(horizon, ground); console.log('hills: ready'); } }).get();
  await planes.start?.();
  const server = Bun.serve({ port: +(args.port ?? 8099), hostname: '127.0.0.1', fetch: handler({ antenna, planes, geoid }) });
  const beast = createBeastServer({ port: args.beast != null ? +args.beast : server.port + 1 });
  const beat = () => { const t = Date.now(); beast.schedule(antenna.tick(planes.at(t), t), t); };
  beat(); setInterval(beat, 1000);
  console.log(`simulated receiver on http://localhost:${server.port}, beast on tcp://127.0.0.1:${beast.port}, planes: ${args.from ?? 'made-up'}\nSIMULATE=http://localhost:${server.port} PORT=5174 bun start`);
}
