// Records real /api/aircraft snapshots for bench/serve.js --replay. Recordings hold real positions
// around wherever the server is configured, so they go to bench/recordings/ (not committed).
//   bun bench/record.js [--url http://localhost:5173] [--minutes 3] [--out bench/recordings/feed.jsonl]
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
  .map((a) => a.trim().split(/\s+/)).map(([k, v]) => [k, v ?? true]));
const url = `${args.url ?? 'http://localhost:5173'}/api/aircraft`;
const out = args.out ?? 'bench/recordings/feed.jsonl';
const end = Date.now() + (+(args.minutes ?? 3)) * 60000;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, '');
let n = 0;
while (Date.now() < end) {
  const snap = await fetch(url).then((r) => r.json()).catch((e) => (console.warn(e.message), null));
  if (snap) { appendFileSync(out, `${JSON.stringify(snap)}\n`); n++; }
  await new Promise((r) => setTimeout(r, 2000));
}
console.log(`${n} snapshots in ${out}`);
