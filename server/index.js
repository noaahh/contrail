// Production server: serves the built app (dist/) and the API (server/app.js).
import { ConfigError, loadConfig } from './config.js';
import { corsFromEnv, createApp } from './app.js';

const ROOT = `${import.meta.dir}/../dist`; // bun run build

// Fail at startup, not on the first request, if config.json is wrong.
let config;
try {
  config = loadConfig();
} catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  console.error(e.message);
  process.exit(1);
}
console.log(config.file ? `config: ${config.file}` : 'config: none found, using the example location (see config.example.json)');
for (const w of config.warnings) console.warn(`config: ${w}`);
console.log(`sources: ${config.sources.map((s) => `${s.id} (${s.kind}${s.own ? ', own' : ''})`).join(', ')}`);
const { auto, list } = config.airports;
console.log(auto ? `airports: looking within ${auto.maxDistanceNm} nm, OurAirports data in ${config.dataDir}` : `airports: ${list.map((a) => a.icao).join(', ') || 'none'}`);

// Web app hosted elsewhere (built with VITE_API_URL): CORS_ORIGINS lists the origins allowed to read the API.
let app;
try {
  app = createApp(config, { corsOrigins: corsFromEnv() });
} catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  console.error(e.message);
  process.exit(1);
}
if (config.simulated) console.log('SIMULATED: the planes are made up or heard by a made-up antenna');
console.log(`data: ${app.store.db.path}`);
app.start();

const server = Bun.serve({
  port: process.env.PORT || 5173,
  hostname: process.env.HOST || '0.0.0.0', // HOST=127.0.0.1 behind a reverse proxy
  async fetch(req, srv) {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/stream' || pathname === '/api/frames') srv.timeout(req, 0); // Bun closes idle connections after 10 s; the heartbeat is every 15 s
    const api = app.handle(req);
    if (api) return api;
    if (pathname.includes('..')) return new Response(null, { status: 404 });
    const file = Bun.file(ROOT + (pathname === '/' ? '/index.html' : pathname));
    if (!(await file.exists())) return new Response(null, { status: 404 });
    // Hashed build output never changes under the same name; the page and the service worker must
    // be revalidated, or a new deploy would not reach installed apps.
    const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    return new Response(file, { headers: { 'Cache-Control': cache } });
  },
});
console.log(`plane-gazing on ${server.url}`);

// Write the passes in progress and the coverage before going.
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
  server.stop(true);
  await app.stop();
  process.exit(0);
});
