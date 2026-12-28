// Benchmark driver: opens the app served by bench/serve.js in headless Chromium over CDP and records
// drawing, scripting, React and memory numbers for a few fixed scenarios: what opens first (the sky on a
// phone, the map otherwise) idle and dragged, and the phone's map idle.
//   bun bench/run.js [--url http://localhost:5190] [--query ?at=23:00] [--settings '{"ambient":false}'] [--counts 50,150,250] [--window 30] [--long]
//                    [--phone] [--shots DIR] [--out results.json] [--label NAME]
// CHROME points at a chrome-headless-shell binary. SwiftShader renders on the CPU, so GPU time is not
// representative: read frame counts, draw calls and main-thread time, not frame rates. drawMs is the
// scene's own time per frame on the main thread (2D canvas and WebGL calls; MapLibre's own frames
// on the map are not in it, its time shows in scriptMsPerMin).
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
  .map((a) => a.trim().split(/\s+/)).map(([k, v]) => [k, v ?? true]));
const URL_ = args.url ?? 'http://localhost:5190';
const PAGE = URL_ + (args.query ?? ''); // e.g. ?at=23:00 for the night look (src/clock.js)
const COUNTS = String(args.counts ?? '50,150,250').split(',').map(Number);
const WINDOW_S = +(args.window ?? 30);
const SCENARIOS = String(args.scenarios ?? 'home,rotate,map').split(',');
const CHROME = process.env.CHROME;
if (!CHROME) { console.error('Set CHROME to a chrome-headless-shell binary.'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- instrumentation injected before any page script --------------------------------------------
const INJECT = `(() => {
  const B = window.__bench = { frames: 0, drawMs: 0, draws: 0, commits: 0, commitMs: 0, maxDrawMs: 0, mapFrames: 0,
    firstFrame: null, firstAircraft: null, firstAircraftDrawn: null, horizon: null, horizonState: null };
  let rid = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), isDisabled: false,
    inject() { return ++rid; }, checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {}, setStrictMode() {},
    onCommitFiberRoot(_, root) { B.commits++; const d = root.current.actualDuration; if (d > 0) B.commitMs += d; },
  };
  // WebGL draw calls, the sky's and MapLibre's alike.
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const f = C?.prototype[k]; if (f) C.prototype[k] = function (...a) { B.draws++; return f.apply(this, a); };
    }
  }
  // Called by src/scene.js when it starts; it reports each frame it draws and the first aircraft.
  window.__planeGazingBench = (scene) => {
    B.scene = scene;
    return {
      frame(ms, mode) {
        B.frames++; B.drawMs += ms; if (ms > B.maxDrawMs) B.maxDrawMs = ms; if (mode !== 'home') B.mapFrames++;
        if (B.firstFrame == null) B.firstFrame = performance.now();
      },
      aircraft() { if (B.firstAircraftDrawn == null) B.firstAircraftDrawn = performance.now(); },
      horizon(state) { B.horizon = performance.now(); B.horizonState = state; },
    };
  };
  B.count = () => ({
    planes: B.scene?.planes.size ?? 0,
    overlayNodes: document.querySelectorAll('#overlay *').length,
    domNodes: document.getElementsByTagName('*').length,
  });
  const watch = setInterval(() => {
    if (document.querySelector('li > button, [data-aircraft]')) { B.firstAircraft = performance.now(); clearInterval(watch); }
  }, 20);
})();`;

// --- CDP plumbing -----------------------------------------------------------------------------
async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'pg-bench-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = Bun.spawn([CHROME, `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`,
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-first-run',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--window-size=1280,800', 'about:blank'], { stdout: 'ignore', stderr: 'ignore' });
  let targets;
  for (let i = 0; i < 100 && !targets; i++) {
    await sleep(100);
    targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => null);
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0;
  const pending = new Map(), handlers = new Map();
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
      msg.error ? reject(new Error(`${msg.error.message}`)) : resolve(msg.result);
    } else if (msg.method) handlers.get(msg.method)?.(msg.params);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
  });
  const close = () => { ws.close(); proc.kill(); rmSync(dir, { recursive: true, force: true }); };
  return { send, on: (m, f) => handlers.set(m, f), close };
}

async function main() {
  const cdp = await launch();
  const { send } = cdp;
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Performance.enable', { timeDomain: 'threadTicks' });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
  // Settings for the run (e.g. ambient mode off for a still idle view), as the app keeps them.
  if (args.settings) {
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('plane-gazing:settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('plane-gazing:settings') || '{}'), ...${args.settings} }))`,
    });
  }
  const phone = !!args.phone;
  if (phone) {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  } else {
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  }
  const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const bench = () => evaluate('(({ frames, drawMs, draws, commits, commitMs, maxDrawMs }) => ({ frames, drawMs, draws, commits, commitMs, maxDrawMs }))(window.__bench)');
  const heap = async () => { await send('HeapProfiler.collectGarbage'); return (await metrics()).JSHeapUsedSize / 1048576; };
  const shot = async (name) => {
    if (!args.shots) return;
    mkdirSync(args.shots, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(args.shots, `${name}.png`), Buffer.from(data, 'base64'));
  };
  // The first button whose text or accessible name is one of `names`.
  const click = (...names) => evaluate(`(() => { const n = ${JSON.stringify(names)}; const b = [...document.querySelectorAll('button')].find((b) => n.includes(b.textContent.trim()) || n.includes(b.getAttribute('aria-label'))); b?.click(); return !!b; })()`);

  async function measure(name, during) {
    await evaluate('window.__bench.maxDrawMs = 0');
    const m0 = await metrics(), b0 = await bench(), t0 = performance.now();
    await during();
    const m1 = await metrics(), b1 = await bench(), s = (performance.now() - t0) / 1000;
    const perMin = (k) => (b1[k] - b0[k]) / s * 60;
    const frames = b1.frames - b0.frames;
    return {
      scenario: name, seconds: +s.toFixed(1),
      framesPerMin: Math.round(perMin('frames')),
      // ms of main-thread time per minute
      scriptMsPerMin: Math.round((m1.ScriptDuration - m0.ScriptDuration) * 1000 / s * 60),
      taskMsPerMin: Math.round((m1.TaskDuration - m0.TaskDuration) * 1000 / s * 60),
      drawMsPerMin: Math.round(perMin('drawMs')),
      drawMsPerFrame: frames ? +((b1.drawMs - b0.drawMs) / frames).toFixed(2) : 0,
      maxDrawMs: Math.round(b1.maxDrawMs),
      glDrawsPerMin: Math.round(perMin('draws')),
      reactCommitsPerS: +((b1.commits - b0.commits) / s).toFixed(2),
      reactMsPerCommit: b1.commits - b0.commits ? +((b1.commitMs - b0.commitMs) / (b1.commits - b0.commits)).toFixed(2) : 0,
      layoutMsPerMin: Math.round(((m1.LayoutDuration - m0.LayoutDuration) + (m1.RecalcStyleDuration - m0.RecalcStyleDuration)) * 1000 / s * 60),
    };
  }

  const results = { label: args.label ?? '', url: URL_, phone, window: WINDOW_S, runs: [] };
  // Warm the HTTP cache (elevation and map tiles) so startup numbers compare warm loads.
  await fetch(`${URL_}/bench/set?count=${COUNTS[0]}`);
  await send('Page.navigate', { url: PAGE });
  await sleep(15000);

  for (const count of COUNTS) {
    await fetch(`${URL_}/bench/set?count=${count}`);
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(500);
    const navAt = performance.now();
    await send('Page.navigate', { url: PAGE });
    let st;
    for (let i = 0; i < 600; i++) {
      await sleep(100);
      st = await evaluate('window.__bench && { firstFrame: window.__bench.firstFrame, firstAircraft: window.__bench.firstAircraft, drawn: window.__bench.firstAircraftDrawn }').catch(() => null);
      if (st?.firstFrame != null && st?.firstAircraft != null && st?.drawn != null) break;
    }
    const run = { count, startup: { firstFrameMs: Math.round(st?.firstFrame ?? -1), firstAircraftMs: Math.round(st?.firstAircraft ?? -1), firstAircraftDrawnMs: Math.round(st?.drawn ?? -1) }, scenarios: [] };
    const since = () => performance.now() - navAt;
    while (since() < 20000) await sleep(200);
    run.startup.horizonMs = Math.round(await evaluate('window.__bench.horizon ?? -1'));
    run.startup.horizon = await evaluate('window.__bench.horizonState');
    await shot(`${phone ? 'phone' : 'home'}-${count}`);
    if (SCENARIOS.includes('home')) run.scenarios.push(await measure(phone ? 'phone home idle' : 'home idle', () => sleep(WINDOW_S * 1000)));
    while (since() < 60000) await sleep(200);
    run.heap1MinMB = +(await heap()).toFixed(1);
    run.counts = await evaluate('window.__bench.count()');
    if (SCENARIOS.includes('rotate') && !phone) {
      run.scenarios.push(await measure('home dragged', async () => {
        const x = 640, y = 450;
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
        const end = performance.now() + WINDOW_S * 1000;
        let i = 0;
        while (performance.now() < end) {
          i++;
          const dx = 200 * Math.sin(i / 60);
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y: y + 20 * Math.sin(i / 23), button: 'left', buttons: 1 });
          await sleep(16);
        }
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
      }));
    }
    if (SCENARIOS.includes('map') && phone) {
      await click('Open the map');
      await sleep(10000);
      await shot(`phone-map-${count}`);
      run.scenarios.push(await measure('phone map idle', () => sleep(WINDOW_S * 1000)));
      await click('Back to your view');
      await sleep(3000);
    }
    if (args.long) {
      while (since() < 600000) await sleep(1000);
      run.heap10MinMB = +(await heap()).toFixed(1);
    }
    results.runs.push(run);
    console.error(JSON.stringify(run));
  }
  cdp.close();
  if (args.out) writeFileSync(args.out, JSON.stringify(results, null, 2));
  console.log(table(results));
}

function table(results) {
  const rows = [];
  for (const r of results.runs) for (const s of r.scenarios) rows.push({ n: r.count, ...s });
  const cols = ['n', 'scenario', 'framesPerMin', 'scriptMsPerMin', 'taskMsPerMin', 'drawMsPerMin', 'drawMsPerFrame', 'maxDrawMs', 'glDrawsPerMin', 'reactCommitsPerS', 'reactMsPerCommit', 'layoutMsPerMin'];
  const out = [`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`];
  for (const row of rows) out.push(`| ${cols.map((c) => row[c]).join(' | ')} |`);
  out.push('', '| n | firstFrameMs | firstAircraftMs | firstAircraftDrawnMs | horizonMs | horizon | heap1MinMB | heap10MinMB | planes | overlayNodes | domNodes |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of results.runs) {
    const c = r.counts ?? {};
    out.push(`| ${r.count} | ${r.startup.firstFrameMs} | ${r.startup.firstAircraftMs} | ${r.startup.firstAircraftDrawnMs} | ${r.startup.horizonMs} | ${r.startup.horizon} | ${r.heap1MinMB} | ${r.heap10MinMB ?? ''} | ${c.planes} | ${c.overlayNodes} | ${c.domNodes} |`);
  }
  return out.join('\n');
}

main().catch((e) => { console.error(e); process.exit(1); });
