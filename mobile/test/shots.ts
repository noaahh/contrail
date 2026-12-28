// The real screens in a browser the size of an iPhone, against test/serve.ts, for comparing with
// docs/mobile/mockups.html. The browser build is only this: a way to look.
//   npx expo export -p web && CHROME=/path/to/chrome-headless-shell bun test/shots.ts OUT [name ...]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [out, ...only] = process.argv.slice(2), CHROME = process.env.CHROME;
if (!out || !CHROME) throw new Error('usage: CHROME=... bun test/shots.ts OUT [name ...]');
mkdirSync(out, { recursive: true });
const DIR = process.env.DIST ?? 'dist';
type Page = Awaited<ReturnType<typeof open>>;
type Shot = { set?: string; width?: number; store?: Record<string, unknown> | null; at?: [number, number, number?]; streets?: boolean; slow?: number; text?: number; pose?: [number, number, number | null]; noLocation?: boolean; run?: (p: Page) => Promise<void> };
const CONNECTED = { follow: true, place: 'home' };
const find = (accuracy = 10, right = 0) => async (p: Page) => {
  await p.click('Find plane');
  await p.run(`window.__pose = { heading: ${200 + right}, pitch: 25, accuracy: ${accuracy} }`);
  await Bun.sleep(4500);
};
// An invented photo, with a credit in it that must stay whole. Nothing is asked of anyone.
const drawing = (reg: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="640" viewBox="0 0 900 640"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#4f86bd"/><stop offset="1" stop-color="#c9dcea"/></linearGradient></defs><rect width="900" height="640" fill="url(#g)"/><path d="M95 330q35-42 130-42h470l70-105h52l-25 118q45 12 45 28t-60 25H190q-70 0-95-24z" fill="#f7f8fa"/><path d="M360 335l-90 150h52l190-150z" fill="#b9c4d0"/><path d="M695 288l70-105h52l-25 118z" fill="hsl(${(reg.charCodeAt(0) * 47) % 360} 65% 50%)"/><g fill="#34495e">${Array.from({ length: 18 }, (_, i) => `<rect x="${235 + i * 24}" y="306" width="10" height="13" rx="4"/>`).join('')}</g><text x="470" y="352" font-family="sans-serif" font-size="26" fill="#34495e">${reg}</text><rect y="600" width="900" height="40" fill="#111"/><text x="16" y="628" font-family="sans-serif" font-size="24" fill="#fff">${reg} · drawing for a test · © nobody</text></svg>`;
const pick = (name: string) => async (p: Page) => { await p.click('Sky timeline'); await row(p, name); };
// In the timeline: one that is only in the sky is under the fold, one with a time goes on the card first.
const hills = async (p: Page) => { for (let i = 0; i < 100 && (await p.run("/Checking|Loading the hills/.test(document.body.innerText)")); i++) await Bun.sleep(250); };
const row = async (p: Page, name: string) => {
  await until(p, 'Also in the sky', 20); await hills(p); await Bun.sleep(600);
  if (!(await p.run(`document.body.innerText.includes(${JSON.stringify(name)})`))) await p.click('Also in the sky');
  await until(p, name, 10); await Bun.sleep(600); await p.click(name); await Bun.sleep(800);
  if (await p.run(`document.body.innerText.includes('Next 20 minutes')`)) await p.click(name);
  await Bun.sleep(1500);
};
// Along a road at so many metres a second, from the walk's place.
const drive = async (p: Page, seconds: number, speed: number, from = 0) => {
  for (let i = 0; i < seconds; i++) { await p.send('Emulation.setGeolocationOverride', { latitude: 46.52 + (from + i * speed) / 111195, longitude: 7.515, accuracy: 8, speed }); await Bun.sleep(1000); }
};
// Holds the phone somewhere. The compass is within so many degrees; null: iOS calls it unreliable.
const hold = (p: Page, heading: number, pitch: number, accuracy: number | null = 35) => p.run(`window.__pose = { heading: ${heading}, pitch: ${pitch}, accuracy: ${accuracy} }`);
const sensors = async (p: Page, n: number) => { const is = (await p.run('window.__sensors ?? 0')); if (is !== n) p.log.push(`${is} listen to the sensors, not ${n}`); };
const dragSky = async (p: Page) => {
  await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 420 }] });
  for (let i = 1; i <= 8; i++) { await Bun.sleep(60); await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 120 + i * 18, y: 420 }] }); }
  await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await Bun.sleep(1500);
};
const HOME = { store: { ...CONNECTED, place: 'auto' }, at: [46.5, 7.5] as [number, number] };
const WALK = { store: { ...CONNECTED, place: 'auto' }, at: [46.52, 7.515] as [number, number] };
const link = async (p: Page, id: string) => { await p.run(`window.__link('contrail://find?pass=${id}')`); await Bun.sleep(1500); };
const AWAY = { set: 'hour=22', store: { ...CONNECTED, place: 'auto' }, at: [46.74, 7.7] as [number, number] };
// Points between the two planes that are closest together, or at one of them.
async function identify(p: Page, cs?: string) {
  await p.click('Identify');
  const all = ['IBE631', 'SWR22Q', 'KLM1951', 'AUA45F', 'DLH9AB', 'HBKXA', 'EJU47KM'];
  for (let i = 0; i < 20; i++) {
    const at = (await Promise.all(all.map((x) => fetch(`${p.base}/test/where?cs=${x}`).then((r) => r.json())))).map((w, k) => ({ ...w, cs: all[k] })).filter((w) => (w.pitch ?? 0) > 5);
    let best: any = null;
    for (const a of at) for (const b of at) { const d = Math.hypot(a.heading - b.heading, a.pitch - b.pitch); if (a !== b && (!best || d < best.d)) best = { d, heading: (a.heading + b.heading) / 2, pitch: (a.pitch + b.pitch) / 2 }; }
    const to = cs ? at.find((w) => w.cs === cs) : best;
    await p.run(`window.__pose = { heading: ${to.heading}, pitch: ${to.pitch}, accuracy: 10 }`);
    await Bun.sleep(200);
  }
}
const data = (name: string, says: string) => async (p: Page) => { await pick(name)(p); await p.click('Flight data'); await Bun.sleep(1200); await until(p, says, 6); };
const until = async (p: Page, text: string, s = 30) => { for (let i = 0; i < s * 4; i++) { if (await p.run(`document.body.innerText.includes(${JSON.stringify(text)})`)) return; await Bun.sleep(250); } await p.expect(text); };
const move = async (p: Page, from: [number, number], to: [number, number]) => {
  await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
  for (let i = 1; i <= 12; i++) { await Bun.sleep(40); await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + ((to[0] - from[0]) * i) / 12, y: from[1] + ((to[1] - from[1]) * i) / 12 }] }); }
  await Bun.sleep(200); await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await Bun.sleep(1200);
};
const swipe = async (p: Page, by: number) => {
  await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 640 }] });
  for (let i = 1; i <= 10; i++) { await Bun.sleep(40); await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 640 + (by * i) / 10 }] }); }
  await Bun.sleep(300); await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await Bun.sleep(900);
};
export const SHOTS: Record<string, Shot> = {
  connect: { store: null },
  'first-run': { store: { place: null } },
  'sky-day': { set: 'hour=14' }, 'sky-golden': { set: 'hour=20.9' }, 'sky-dusk': { set: 'hour=22.3' }, 'sky-night': { set: 'hour=0.8' },
  selected: { set: 'hour=22', run: pick('Swiss A220') },
  flight: { set: 'hour=22', run: async (p) => { await pick('Swiss A220')(p); await p.click('Flight data'); await Bun.sleep(1200); } },
  'flight-slow': { set: 'hour=14', slow: 60000, run: async (p) => { await pick('Swiss A220')(p); await p.click('Flight data'); await Bun.sleep(9000); } },
  // The first photo is still on its way when another plane is chosen.
  switched: { set: 'hour=22', slow: 2500, run: async (p) => { await pick('Swiss A220')(p); await p.click('Back'); await row(p, 'KLM 737'); await Bun.sleep(4500); } },
  fast: { set: 'hour=14', ...WALK, run: (p) => drive(p, 15, 14) },
  'fast-selected': { set: 'hour=14', ...WALK, run: async (p) => { await pick('Swiss A220')(p); await drive(p, 15, 14); } },
  // Too fast while finding: Find ends, the plane stays chosen.
  'fast-find': { set: 'hour=0.8', ...WALK, run: async (p) => { await pick('Swiss A220')(p); await find()(p); await drive(p, 14, 14); } },
  // Fast and slow again with Flight data open: it stays, and behind it Find is back.
  'fast-over': { set: 'hour=14', ...WALK, run: async (p) => { await pick('Swiss A220')(p); await drive(p, 13, 14); await p.click('Flight data'); await drive(p, 13, 1, 182); await p.expect('Done'); await p.click('Done'); await Bun.sleep(900); await p.expect('Find plane'); } },
  // The same with the short sheet, and with the timeline open: it stays open, and Find is back behind it.
  'slow-short': { set: 'hour=14', ...WALK, run: async (p) => { await pick('Swiss A220')(p); await drive(p, 12, 14); await p.expect('Find resumes when you slow down.'); await drive(p, 13, 1, 168); await p.expect('Find plane'); } },
  'slow-timeline': { set: 'hour=14', ...WALK, run: async (p) => { await p.click('Sky timeline'); await drive(p, 12, 14); await p.expect('Moving quickly'); await drive(p, 13, 1, 168); await p.expect('Here · Next 20 minutes'); await p.click('Done'); await Bun.sleep(900); await p.expect('Identify'); } },
  'fast-identify': { set: 'hour=14', ...WALK, run: async (p) => { await p.click('Identify'); await Bun.sleep(800); await p.run('window.__pose = { heading: 200, pitch: 25, accuracy: 10 }'); await Bun.sleep(1000); await drive(p, 13, 14); await p.expect('Identify resumes when you slow down.'); } },
  'text-selected': { set: 'hour=22', text: 1.35, run: pick('Swiss A220') }, 'text-selected-xl': { set: 'hour=22', text: 1.94, run: pick('Swiss A220') },
  'text-flight': { set: 'hour=22', text: 1.35, run: async (p) => { await pick('Swiss A220')(p); await p.click('Flight data'); await Bun.sleep(1200); } },
  'text-flight-xl': { set: 'hour=22', text: 1.94, run: async (p) => { await pick('Swiss A220')(p); await p.click('Flight data'); await Bun.sleep(1200); } },
  'flight-none': { set: 'hour=22', run: data('Cessna 172', 'Route unknown') },
  'flight-day': { set: 'hour=14', run: data('KLM 737', 'Estimated progress') },
  'flight-fast': { set: 'hour=14', ...WALK, run: async (p) => { await data('Swiss A220', 'Your history')(p); await drive(p, 12, 14); await p.expect('Moving quickly · positions are approximate'); } },
  'flight-end': { set: 'hour=22', run: async (p) => { await data('Swiss A220', 'Estimated progress')(p); await swipe(p, -520); } },
  'flight-narrow': { set: 'hour=22&doubt=1', width: 375, run: data('easyJet A320neo', 'Route uncertain') },
  'flight-small': { set: 'hour=22&doubt=1', width: 320, run: data('easyJet A320neo', 'Route uncertain') },
  'flight-doubt': { set: 'hour=22&doubt=1', run: data('easyJet A320neo', 'Route uncertain') },
  'flight-climb': { set: 'hour=22&doubt=1', run: data('Citation', 'Climbing, so it may not be heading to Talstadt.') },
  'short-doubt': { set: 'hour=22&doubt=1', run: async (p) => { await pick('easyJet A320neo')(p); await p.expect('Possible route · LIS to GVA'); } },
  'flight-old': { set: 'hour=22&stale=14', run: async (p) => { await pick('Swiss A220')(p); await p.click('Flight data'); await until(p, 'As of'); await Bun.sleep(600); } },
  'flight-lost': { set: 'hour=22&stale=14', run: async (p) => { await pick('Swiss A220')(p); await p.click('Flight data'); await until(p, 'Lost track', 80); await Bun.sleep(600); } },
  // The photo's address comes while the sheet is open: at the top, and scrolled down.
  'flight-late': { set: 'hour=22&late=8', run: async (p) => { await pick('Swiss A220')(p); await p.click('Flight data'); await until(p, 'Image via'); await Bun.sleep(1500); } },
  'flight-late-down': { set: 'hour=22&late=9', run: async (p) => {
    await pick('Swiss A220')(p); await p.click('Flight data'); await Bun.sleep(1000); await swipe(p, -200);
    const y = () => p.run(`[...document.querySelectorAll('*')].find((e) => e.childElementCount === 0 && e.textContent === 'Aircraft').getBoundingClientRect().y`);
    const was = await y(); await until(p, 'Image via'); await Bun.sleep(1000);
    if (Math.abs((await y()) - was) > 1) p.log.push(`moved from ${was} to ${await y()}`);
  } },
  map: { set: 'hour=22', streets: true, run: async (p) => { await p.click('Map'); await Bun.sleep(9000); } },
  'map-selected': { set: 'hour=22', streets: true, run: async (p) => { await pick('Swiss A220')(p); await p.click('Map'); await Bun.sleep(12000); } },
  // As in Expo Go: a server with streets, an app without MapLibre.
  'map-plain': { set: 'hour=14', ...WALK, run: async (p) => { await p.click('Map'); await Bun.sleep(1500); } },
  'map-failed': { set: 'hour=22&streets=0', streets: true, run: async (p) => { await p.click('Map'); await Bun.sleep(3500); } },
  'map-pick': { set: 'hour=14', ...WALK, streets: true, run: async (p) => { await p.click('Where you stand'); await Bun.sleep(700); await p.click('On the map'); await Bun.sleep(4000); } },
  // The phone turns the sky, also with a compass that is only fairly sure.
  following: { set: 'hour=22', ...HOME, pose: [225, 10, 35], run: async (p) => { await Bun.sleep(1500); await sensors(p, 1); await p.expect('South west'); } },
  // Lying on its back on a table, then held overhead.
  table: { set: 'hour=22', ...HOME, pose: [225, 10, 35], run: async (p) => { await Bun.sleep(1000); await hold(p, 40, -88); await Bun.sleep(1500); await p.expect('South west'); } },
  overhead: { set: 'hour=0.8', ...HOME, pose: [225, 30, 35], run: async (p) => { await Bun.sleep(1000); await hold(p, 45, 85); await Bun.sleep(1500); await p.expect('Overhead'); } },
  paused: { set: 'hour=22', ...HOME, pose: [225, 10, 35], run: async (p) => { await Bun.sleep(1000); await dragSky(p); await sensors(p, 0); await p.expect('Follow phone'); } },
  // Follow phone comes back from there; a plane takes the view, and closing it gives it back.
  resumed: { set: 'hour=22', ...HOME, pose: [225, 10, 35], run: async (p) => {
    await Bun.sleep(1000); await dragSky(p); await p.click('Follow phone'); await Bun.sleep(1500); await sensors(p, 1); await p.expect('South west');
    await pick('Swiss A220')(p); await sensors(p, 0); await p.expect('Follow phone'); await p.click('Back'); await Bun.sleep(700); await sensors(p, 0); await p.click('Done'); await Bun.sleep(1500); await sensors(p, 1); await p.expect('South west');
    await p.click('Map'); await Bun.sleep(1500); await sensors(p, 0); await p.click('Back to sky'); await Bun.sleep(1500); await sensors(p, 1);
    await p.click('Where you stand'); await Bun.sleep(1200); await sensors(p, 0); await p.click('Done'); await Bun.sleep(1200); await sensors(p, 1);
  } },
  // With the plane chosen and the phone turned away from it.
  'following-selected': { set: 'hour=22', ...HOME, pose: [20, 10, 35], run: async (p) => { await pick('Swiss A220')(p); await p.click('Follow phone'); await Bun.sleep(2000); await sensors(p, 1); await p.expect('North'); } },
  uncertain: { set: 'hour=22', ...HOME, pose: [225, 10, 35], run: async (p) => { await Bun.sleep(1000); await hold(p, 300, 10, null); await Bun.sleep(3500); await p.expect('Compass uncertain'); await p.expect('South west'); await sensors(p, 1); } },
  'no-compass': { set: 'hour=22', ...HOME, run: async (p) => { await Bun.sleep(9500); await p.expect('Retry compass'); await sensors(p, 0); } },
  'location-off': { set: 'hour=22', noLocation: true, run: async (p) => { await p.expect('Location off'); await sensors(p, 0); } },
  'follow-ask': { set: 'hour=22', store: { follow: null, place: 'home' }, run: async (p) => { await p.click('Follow phone'); await Bun.sleep(900); await p.expect('Your view stays at home.'); } },
  'follow-off': { set: 'hour=22', ...HOME, store: { follow: false, place: 'auto' }, pose: [20, 10, 10], run: async (p) => { await sensors(p, 0); } },
  timeline: { set: 'hour=21.4155&evening=1', run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(1500); await p.expect('Sunset · 21:27'); await p.expect('Iberia A319'); } },
  'timeline-busy': { set: 'hour=21.6&busy=1', run: async (p) => { await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); } },
  'timeline-quiet': { set: 'hour=21.5&quiet=1', run: async (p) => { await p.click('Sky timeline'); await until(p, 'A quiet stretch'); await Bun.sleep(900); } },
  'timeline-away': { set: 'hour=14&evening=1', ...WALK, run: async (p) => { await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); await p.expect('Here · Next 20 minutes'); } },
  'timeline-late': { set: 'hour=22&evening=1&freeze=8', run: async (p) => { await p.click('Sky timeline'); await until(p, 'Updates delayed', 40); await Bun.sleep(900); } },
  'timeline-offline': { set: 'hour=22&evening=1&freeze=1', run: async (p) => { await p.click('Sky timeline'); await until(p, 'Offline · last update', 90); await Bun.sleep(900); } },
  'timeline-fast': { set: 'hour=14&evening=1', ...WALK, run: async (p) => { await p.click('Sky timeline'); await drive(p, 13, 14); await p.expect('Moving quickly'); } },
  'timeline-text': { set: 'hour=21.4155&evening=1', text: 1.35, run: async (p) => { await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); } },
  'timeline-text-xl': { set: 'hour=21.4155&evening=1', text: 1.94, run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(1500); } },
  'timeline-narrow': { set: 'hour=21.4155&evening=1', width: 375, run: async (p) => { await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); } },
  'timeline-small': { set: 'hour=21.4155&evening=1', width: 320, run: async (p) => { await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); } },
  // Along the strip, up the list, and from its top down: the last one closes the sheet, the others do not.
  'timeline-drag': { set: 'hour=22&evening=1', run: async (p) => {
    await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); await move(p, [90, 240], [250, 246]); await p.expect('North · '); await p.expect('Find plane · in about 1');
    await move(p, [200, 700], [200, 500]); await p.expect('Home · Next 20 minutes');
  } },
  'timeline-pull': { set: 'hour=22&evening=1', run: async (p) => {
    await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); await move(p, [200, 640], [205, 700]); await p.expect('Home · Next 20 minutes');
    await move(p, [200, 420], [205, 660]); if (await p.run("document.body.innerText.includes('Next 20 minutes')")) p.log.push('still open');
  } },
  // Find from the card, with the large sheet open above the sky.
  'timeline-find': { set: 'hour=22&evening=1', ...HOME, run: async (p) => { await p.click('Sky timeline'); await hills(p); await Bun.sleep(1500); await p.click('Find plane'); await hold(p, 200, 25, 10); await Bun.sleep(3500); await p.expect('Done'); await p.expect('Swiss A220'); } },
  history: { set: 'hour=22&log=1', run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(700); await p.click('History'); await Bun.sleep(1200); await p.expect('Last 20 minutes'); await p.expect('Today, 20 June'); } },
  // An older one brings its own 20 minutes, and the whole day stays there to read.
  'history-older': { set: 'hour=22&log=1', run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(700); await p.click('History'); await Bun.sleep(1200); await p.click('Earlier today'); await Bun.sleep(400); await p.click('Austrian E195'); await Bun.sleep(900); await p.expect('OE-LWA'); await p.expect('Recorded over home'); } },
  'history-text': { set: 'hour=22&log=1', text: 1.94, run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(700); await p.click('History'); await Bun.sleep(1200); } },
  'history-marked': { set: 'hour=22', run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(700); await p.click('History'); await Bun.sleep(900); await p.click('Previous day'); await Bun.sleep(900); await p.expect('Yesterday, 19 June'); await p.click('Earlier that day'); await Bun.sleep(300); await p.click('KLM 737'); await Bun.sleep(300); await p.click('Spotted it'); await Bun.sleep(700); await p.expect('Spotted · Undo'); } },
  light: { set: 'hour=21.55', run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(700); await p.click('Light & sky'); await Bun.sleep(900); await p.expect('Talstadt'); await p.expect('Your receiver'); } },
  'light-end': { set: 'hour=21.8', run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(700); await p.click('Light & sky'); await Bun.sleep(900); await p.expect('Already in shadow'); await swipe(p, -480); await p.click('Back to timeline'); await Bun.sleep(400); await p.expect('Next 20 minutes'); await p.click('Light & sky'); await Bun.sleep(700); await swipe(p, -480); } },
  'light-text': { set: 'hour=21.55', text: 1.94, run: async (p) => { await p.click('Sky timeline'); await Bun.sleep(700); await p.click('Light & sky'); await Bun.sleep(900); await swipe(p, -200); } },
  // An alert about home, opened at home and somewhere else.
  'alert-home': { set: 'hour=22', store: { ...CONNECTED, place: 'auto' }, at: [46.5, 7.5], run: async (p) => { await link(p, 'pass-1'); await p.run('window.__pose = { heading: 200, pitch: 25, accuracy: 10 }'); await Bun.sleep(3000); await p.expect('Done'); } },
  'alert-away': { ...AWAY, run: async (p) => { await link(p, 'pass-1'); await p.expect('Check here'); } },
  'alert-preview': { ...AWAY, run: async (p) => { await link(p, 'pass-1'); await p.click('Show home sky'); await Bun.sleep(4000); await p.expect('View from home'); await p.expect('Use my location'); } },
  'alert-returned': { ...AWAY, run: async (p) => { await link(p, 'pass-1'); await p.click('Show home sky'); await Bun.sleep(3000); await p.click('Return to Here'); await Bun.sleep(1500); await p.expect('Here · '); } },
  'alert-absent': { ...AWAY, run: async (p) => { await link(p, 'pass-1'); await p.click('Check here'); await Bun.sleep(21500); await p.expect('isn’t in your sky'); } },
  'alert-here': { ...WALK, set: 'hour=22', run: async (p) => { await link(p, 'pass-1'); await p.click('Check here'); await Bun.sleep(4000); await p.expect('Iberia A319'); await p.expect('Find plane'); } },
  'alert-ended': { ...AWAY, run: async (p) => { await link(p, 'pass-old'); await p.expect('Spotted it'); } },
  'alert-other': { ...AWAY, run: async (p) => { await link(p, 'somebody-elses'); } },
  // Driving: the plane is shown, nothing is pointed at and nothing is asked.
  'alert-fast': { ...WALK, set: 'hour=22', run: async (p) => { await drive(p, 13, 14); await link(p, 'pass-1'); await p.click('Check here'); await drive(p, 3, 14, 182); await p.expect('Find resumes when you slow down.'); } },
  place: { set: 'hour=22', store: { ...CONNECTED, place: 'auto' }, at: [46.52, 7.515], run: async (p) => { await p.click('Where you stand'); await Bun.sleep(600); } },
  walk: { set: 'hour=14', store: { ...CONNECTED, place: 'auto' }, at: [46.52, 7.515] },
  offline: { set: 'hour=0.8', run: async (p) => { await p.send('Network.enable'); await p.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }); await Bun.sleep(1500); } },
  // iOS was never asked, and is not asked now: words only.
  'find-unasked': { set: 'hour=0.8', store: { place: 'home', follow: null }, run: async (p) => { await p.click('Find plane'); await Bun.sleep(1500); await p.expect('Face south west'); await p.expect('Spotted it'); } },
  'find-search': { set: 'hour=0.8', store: { ...CONNECTED, place: 'auto' }, at: [46.5, 7.5], run: find() },
  // Lowered again while finding: the sky stays level, not a screen full of dark ground.
  'find-lowered': { set: 'hour=22', ...HOME, run: async (p) => { await pick('Swiss A220')(p); await p.click('Find plane'); await hold(p, 200, 10, 10); await Bun.sleep(1500); await hold(p, 200, -50, 10); await Bun.sleep(1800); await p.expect('Raise your phone'); } },
  // Found to be somewhere else while finding: the same plane comes back with the new feed, and Find goes on.
  'find-moved': { set: 'hour=22', ...HOME, run: async (p) => { await pick('Swiss A220')(p); await p.click('Find plane'); await hold(p, 200, 10, 10); await Bun.sleep(1000); for (let i = 0; i < 8; i++) { await p.send('Emulation.setGeolocationOverride', { latitude: 46.74 + i * 1e-5, longitude: 7.7, accuracy: 8 }); await Bun.sleep(900); } await p.expect('Done'); } },
  'find-uncertain': { set: 'hour=0.8', store: { ...CONNECTED, place: 'auto' }, at: [46.5, 7.5], run: find(50) },
  'find-aligned': { set: 'hour=0.8', store: { ...CONNECTED, place: 'auto' }, at: [46.5, 7.5], run: async (p) => {
    await pick('KLM 737')(p); await p.expect('KLM 737'); await p.click('Find plane'); await Bun.sleep(300); await p.expect('Done');
    for (let i = 0; i < 25; i++) { const w = await fetch(`${p.base}/test/where?cs=KLM1951`).then((r) => r.json()); await p.run(`window.__pose = ${JSON.stringify({ ...w, accuracy: 10 })}`); await Bun.sleep(200); }
    await p.expect('Look up here');
  } },
  identify: { set: 'hour=14&crowd=1', store: { ...CONNECTED, place: 'auto' }, at: [46.52, 7.515], run: identify },
  'identify-likely': { set: 'hour=14', store: { ...CONNECTED, place: 'auto' }, at: [46.52, 7.515], run: (p) => identify(p, 'IBE631') },
  logbook: { set: 'hour=22&log=1', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(900); } },
  'logbook-full': { set: 'hour=22&log=2', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); } },
  'logbook-type': { set: 'hour=22&log=2', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); await p.click('Cessna 172, 2'); await Bun.sleep(600); } },
  'logbook-types': { set: 'hour=22&log=2', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); await p.click('types'); await Bun.sleep(600); } },
  'logbook-airlines': { set: 'hour=22&log=2', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); await p.click('airlines'); await Bun.sleep(600); } },
  'logbook-airports': { set: 'hour=22&log=2', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); await p.click('airports'); await Bun.sleep(600); } },
  'logbook-airport': { set: 'hour=22&log=2', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); await p.click('airports'); await Bun.sleep(500); await p.click('Vienna'); await Bun.sleep(600); } },
  'logbook-types-text': { set: 'hour=22&log=2', text: 1.6, run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); await p.click('types'); await Bun.sleep(600); } },
  'logbook-older': { set: 'hour=22&log=2', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); await p.run(`[...document.querySelectorAll('div')].filter((e) => e.scrollHeight > e.clientHeight + 100 && getComputedStyle(e).overflowY === 'auto').at(-1).scrollTop = 9999`); await Bun.sleep(900); } },
  'logbook-320': { set: 'hour=22&log=2', width: 320, run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); } },
  'logbook-text': { set: 'hour=22&log=2', text: 1.6, run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); } },
  'logbook-empty': { set: 'hour=22', run: async (p) => { await p.run(`window.__choose = 'Logbook'`); await p.click('Menu'); await Bun.sleep(1200); } },
  settings: { set: 'hour=22', run: async (p) => { await p.run(`window.__choose = 'Settings'`); await p.click('Menu'); await Bun.sleep(600); } },
};

// Whatever ends this script ends what it started.
const started = new Set<{ kill(): void }>();
process.on('exit', () => started.forEach((p) => p.kill()));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));

async function open(name: string, shot: Shot, port: number) {
  const base = `http://127.0.0.1:${port}`, dir = mkdtempSync(join(tmpdir(), 'contrail-shot-')), dbg = port + 1;
  const fixture = Bun.spawn(['bun', join(import.meta.dir, 'serve.ts'), '--port', `${port}`, '--dir', DIR], { stdout: 'ignore', stderr: 'inherit' });
  const chrome = Bun.spawn([CHROME!, `--remote-debugging-port=${dbg}`, `--user-data-dir=${dir}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-first-run', 'about:blank'], { stdout: 'ignore', stderr: 'ignore' });
  started.add(fixture); started.add(chrome);
  let target: any;
  for (let i = 0; i < 300 && !target; i++) { await Bun.sleep(100); target = (await fetch(`http://127.0.0.1:${dbg}/json/list`).then((r) => r.json()).catch(() => [])).find((t: any) => t.type === 'page'); }
  for (let i = 0; i < 100; i++) { if (await fetch(`${base}/test/set?${shot.set ?? ''}`).then((r) => r.ok).catch(() => false)) break; await Bun.sleep(100); }
  const ws = new WebSocket(target.webSocketDebuggerUrl), waits = new Map<number, (v: any) => void>(), log: string[] = [];
  await new Promise((r) => { ws.onopen = r; });
  let n = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data as string);
    if (m.id) waits.get(m.id)?.(m.result ?? m.error);
    else if (m.method === 'Fetch.requestPaused') {
      const reg = new URL(m.params.request.url).pathname.slice(1, -4);
      setTimeout(() => void send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }, { name: 'Access-Control-Allow-Origin', value: '*' }], body: Buffer.from(drawing(reg)).toString('base64') }), shot.slow ?? 0);
    }
    else if (m.method === 'Runtime.exceptionThrown') log.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) log.push(m.params.args.map((a: any) => a.value ?? a.description).join(' '));
  };
  const send = (method: string, params = {}) => new Promise<any>((r) => { waits.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const run = async (expression: string) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  await send('Page.enable'); await send('Runtime.enable'); await send('Fetch.enable', { patterns: [{ urlPattern: 'https://photos.example/*' }] });
  // Larger text as iOS does it: every size and line height times so much, and the app is told.
  if (shot.text) await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__fontScale = ${shot.text}; (() => { const done = new WeakSet(), k = ${shot.text}; setInterval(() => { for (const s of document.styleSheets) { const all = (rs) => { for (const r of rs) { if (r.cssRules?.length) all(r.cssRules); if (!r.style || done.has(r)) continue; done.add(r); for (const p of ['font-size', 'line-height']) { const v = r.style.getPropertyValue(p); if (v.endsWith('px') && parseFloat(v)) r.style.setProperty(p, parseFloat(v) * k + 'px'); } } }; try { all(s.cssRules); } catch {} } }, 100); })()` });
  if (shot.noLocation) await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Navigator.prototype.geolocation' });
  // Out in the world a phone is held somewhere; no-compass is the one that is not.
  const pose = shot.pose ?? (shot.at && name !== 'no-compass' ? [200, 25, 10] : null);
  if (pose) await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__pose = { heading: ${pose[0]}, pitch: ${pose[1]}, accuracy: ${pose[2]} }` });
  if (shot.streets) await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__streets = true' });
  await send('Emulation.setDeviceMetricsOverride', { width: shot.width ?? 393, height: 852, deviceScaleFactor: +(process.env.DPR ?? 2), mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34 } });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'Europe/Zurich' });
  if (shot.at) { await send('Browser.grantPermissions', { permissions: ['geolocation'] }); await send('Emulation.setGeolocationOverride', { latitude: shot.at[0], longitude: shot.at[1], accuracy: shot.at[2] ?? 8 }); }
  if (shot.store !== null) await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('settings', ${JSON.stringify(JSON.stringify({ server: base, ...CONNECTED, ...shot.store }))})` });
  // The shaders run on the CPU here: ten frames a second leave it time for the rest.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 100); window.cancelAnimationFrame = clearTimeout;' });
  await send('Page.navigate', { url: base });
  const page = {
    base, send, run, log,
    // By what is on it or what it is called, as a person or VoiceOver would.
    async click(text: string): Promise<void> {
      const at = await run(`(() => { const t = ${JSON.stringify(text)}, all = [...document.querySelectorAll('[role=button],button,[tabindex="0"]')].filter((e) => e.getBoundingClientRect().width); const on = (e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }; all.sort((a, b) => on(b) - on(a)); const e = all.find((e) => e.getAttribute('aria-label') === t || e.innerText.trim() === t) ?? all.filter((e) => (e.getAttribute('aria-label') ?? '').includes(t) || e.innerText.includes(t)).find((e, _, l) => !l.some((x) => x !== e && e.contains(x))); if (!e) return null; const v = e.getBoundingClientRect(); const top = document.elementFromPoint(v.x + v.width / 2, v.y + v.height / 2); if (!e.contains(top)) { let q = e.parentElement; while (q && !(/auto|scroll/.test(getComputedStyle(q).overflowY) && q.scrollHeight > q.clientHeight)) q = q.parentElement; if (q) { const r = q.getBoundingClientRect(); q.scrollTop += v.top + v.height / 2 - r.top - r.height / 2; } } const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2, v.y !== b.y]; })()`);
      if (at?.[2]) { await Bun.sleep(500); return page.click(text); } // it had to be scrolled to
      if (!at) { log.push(`no button "${text}"`); return; }
      await page.tap(at[0], at[1]);
    },
    async expect(text: string) { if (!(await run(`document.body.innerText.includes(${JSON.stringify(text)})`))) log.push(`"${text}" is not on screen`); },
    async tap(x: number, y: number) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await Bun.sleep(60);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async save() { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64')); },
    close() { ws.close(); chrome.kill(); fixture.kill(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* still closing */ } },
  };
  return page;
}

// A few at a time: each has its own server, so each has its own hour.
const list = Object.entries(SHOTS).filter(([k]) => !only.length || only.includes(k));
let next = 0;
await Promise.all(Array.from({ length: +(process.env.LANES ?? 1) }, async () => {
  while (next < list.length) {
    const [name, shot] = list[next++], page = await open(name, shot, 10000 + (process.pid % 100) * 200 + next * 2); // its own, and below the ones the system hands out
    try {
      await Bun.sleep(+(process.env.WAIT ?? 9000));
      await shot.run?.(page);
      await page.save();
      console.log(name, [...new Set(page.log)].map((l) => String(l).slice(0, 300)).join('\n   ') || 'ok');
    } finally { page.close(); }
  }
}));
process.exit(0);
