import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { loadConfig } from './server/config.js';
import { corsFromEnv, createApp } from './server/app.js';
import { APP_NAME, DESCRIPTION, TAGLINE } from './src/brand.js';

// The web manifest, from the name and tagline in src/brand.js.
const manifest = () => JSON.stringify({
  name: APP_NAME, short_name: APP_NAME, description: `${TAGLINE} ${DESCRIPTION}`,
  start_url: '/', scope: '/', display: 'standalone', orientation: 'any',
  background_color: '#05070d', theme_color: '#05070d',
  icons: [
    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
}, null, 2);

const PUBLIC_SHELL = ['/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: 'brand', // title and manifest from src/brand.js
    transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME).replaceAll('%APP_TAGLINE%', TAGLINE),
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_, res) => { res.setHeader('Content-Type', 'application/manifest+json'); res.end(manifest()); });
    },
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: manifest() }); },
  }, {
    name: 'api', // the same /api/* as server/index.js
    // Block body on purpose: a configureServer that returns a function runs it as a post-hook,
    // after Vite's own middlewares, so `(s) => s.middlewares.use(...)` would never be reached.
    configureServer(server) {
      const config = loadConfig(); // a bad config.json stops the dev server with its message
      for (const w of config.warnings) console.warn(`config: ${w}`);
      const app = createApp(config, { corsOrigins: corsFromEnv() });
      app.start();
      server.httpServer?.once('close', () => app.stop());
      server.middlewares.use(async (req, res, next) => {
        if (!req.url.startsWith('/api/')) return next();
        const abort = new AbortController();
        res.once('close', () => abort.abort()); // e.g. a closed event stream
        const chunks = [];
        if (req.method !== 'GET' && req.method !== 'HEAD') for await (const c of req) chunks.push(c);
        const response = await app.handle(new Request(new URL(req.url, `http://${req.headers.host ?? 'localhost'}`), {
          method: req.method, headers: req.headers, signal: abort.signal, ...(chunks.length && { body: Buffer.concat(chunks) }),
        }));
        res.writeHead(response.status, Object.fromEntries(response.headers));
        if (!response.body) return res.end();
        // Streamed chunk by chunk, so /api/stream events arrive as they are sent.
        const reader = response.body.getReader();
        abort.signal.addEventListener('abort', () => reader.cancel().catch(() => {}));
        try {
          for (let r; !(r = await reader.read()).done;) res.write(r.value);
        } catch {}
        res.end();
      });
    },
  }, {
    name: 'service-worker', // fills in the app shell list, see src/sw.js
    apply: 'build',
    writeBundle({ dir }, bundle) {
      // Scripts and styles up front; fonts (one file per subset) and the map (MapLibre is the
      // biggest part of the app and only needed once the map is opened) are cached when first used.
      const code = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f) && !/^assets\/(maplibre-gl|map-view)-/.test(f));
      const shell = ['/', ...code.map((f) => `/${f}`), ...PUBLIC_SHELL];
      const hash = createHash('sha256');
      for (const f of Object.values(bundle)) hash.update(f.fileName).update(f.code ?? f.source);
      const version = hash.digest('hex').slice(0, 12);
      const sw = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace('self.__VERSION__', JSON.stringify(version))
        .replace('self.__SHELL__', JSON.stringify(shell))
        .replace('self.__NAME__', JSON.stringify(APP_NAME));
      writeFileSync(`${dir}/sw.js`, sw);
    },
  }],
  resolve: { alias: [
    // bench/run.js reads React render durations, which only the profiling build records.
    ...(process.env.PG_PROFILE ? [{ find: /^react-dom\/client$/, replacement: 'react-dom/profiling' }] : []),
  ] },
  // MapLibre is one 1 MB chunk, loaded only when the map is opened.
  build: { target: 'es2022', chunkSizeWarningLimit: 1100 },
  // host: reachable from a phone on the LAN. Agent worktrees and the data dir are not app source.
  server: { port: 5173, host: true, watch: { ignored: ['**/.*/**', '**/data/**'] } },
});
