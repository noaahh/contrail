// End-to-end proof against the real `readsb` (docs/station.md: "How we know the fake is right").
// Starts the fake receiver's Beast TCP feed with made-up traffic at the example location, feeds it
// to `readsb --net-only --net-connector 127.0.0.1,PORT,beast_in --write-json DIR`, lets it run
// ~40 s, and compares readsb's aircraft.json against the made-up ADS-B planes.
//
// Usage:
//   bun bench/check-readsb.js [--readsb /path/to/readsb] [--seconds 40] [--count 80] [--seed 1]
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { distance } from '../core/geo.js';
import { NO_GEOID } from '../core/geoid.js';
import { reckon, toFix } from '../core/tracker.js';
import { createAntenna, isMute } from './antenna.js';
import { createBeastServer } from './receiver.js';
import { createTraffic } from './traffic.js';

const LOCATION = { lat: 47.3779, lon: 8.5403, alt: 408, eyeHeightM: 1.7 }; // example location only

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
  .map((a) => a.trim().split(/\s+/)).map(([k, v]) => [k, v ?? true]));

const readsbBin = args.readsb ?? process.env.READSB ?? 'readsb';
const seconds = +(args.seconds ?? 40);
const count = +(args.count ?? 80);
const seed = +(args.seed ?? 1);

if (!Bun.which(readsbBin)) {
  console.error(`readsb binary not found: ${readsbBin}`);
  console.error('Pass --readsb /path/to/readsb or run inside nix shell nixpkgs#readsb');
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'contrail-readsb-'));
const start = Date.now();
const traffic = createTraffic({ location: LOCATION, radiusNm: 60, count, seed, start });
const antenna = createAntenna({ location: LOCATION, geoid: NO_GEOID, seed });
const beast = createBeastServer({ port: 0, hostname: '127.0.0.1' });

const proc = Bun.spawn([
  readsbBin,
  '--net-only',
  '--net-connector', `127.0.0.1,${beast.port},beast_in`,
  '--write-json', dir,
  '--write-json-every', '1',
  '--quiet',
], { stdout: 'ignore', stderr: 'pipe' });

let latestPlanes = [];
const beat = () => {
  const now = Date.now();
  latestPlanes = traffic.snapshot(now);
  const frames = antenna.tick(latestPlanes, now);
  beast.schedule(frames, now);
};

let timer = null;
try {
  // Wait briefly for readsb to connect to the Beast TCP server before starting the clock.
  for (let i = 0; i < 50 && beast.clients() === 0; i++) await Bun.sleep(100);
  if (beast.clients() === 0) throw new Error('readsb did not connect to Beast TCP port');

  beat();
  timer = setInterval(beat, 1000);
  console.log(`feeding readsb (${readsbBin}) on 127.0.0.1:${beast.port} for ${seconds}s (count=${count}, seed=${seed})...`);
  await Bun.sleep(seconds * 1000);
  clearInterval(timer);
  timer = null;

  // Give readsb one final JSON write cycle to flush the last second's frames.
  await Bun.sleep(1200);
  const json = JSON.parse(readFileSync(join(dir, 'aircraft.json'), 'utf8'));
  const readsbAt = json.now * 1000;
  const truthAt = traffic.snapshot(readsbAt);
  const truthByHex = new Map(truthAt.map((a) => [a.hex.toLowerCase(), a]));
  const antSnap = antenna.aircraft(readsbAt);
  const readsbByHex = new Map(json.aircraft.map((a) => [a.hex.toLowerCase(), a]));

  // All active ADS-B planes the antenna heard recently with positions (excluding mute Mode S planes).
  // Planes with fewer than 12 antenna messages just entered range (or started a new lap) too late for
  // readsb to collect a global CPR pair + confirmation, so report them separately.
  const heardAdsb = antSnap.aircraft.filter((a) => !isMute(a.hex) && a.lat != null && a.seen_pos <= 10 && truthByHex.has(a.hex.toLowerCase()));
  const expectedAdsb = heardAdsb.filter((a) => a.messages >= 12);
  const justEntered = heardAdsb.filter((a) => a.messages < 12);
  const expectedMute = antSnap.aircraft.filter((a) => isMute(a.hex) && a.seen <= 10 && truthByHex.has(a.hex.toLowerCase()));

  const posErrors = [], altErrors = [], gsErrors = [], trackErrors = [];
  const failures = [];
  let matched = 0, callsignOk = 0;

  for (const ant of expectedAdsb) {
    const hex = ant.hex.toLowerCase();
    const truth = truthByHex.get(hex);
    const got = readsbByHex.get(hex);
    if (!got) {
      failures.push(`${hex} (${truth.flight.trim()}): missing from readsb aircraft.json (antenna msgs=${ant.messages}, rssi=${ant.rssi})`);
      continue;
    }
    matched++;
    const csExp = truth.flight.trim(), csGot = got.flight?.trim() ?? null;
    if (csGot === csExp) callsignOk++;
    else failures.push(`${hex}: callsign expected ${csExp}, got ${csGot}`);

    if (!Number.isFinite(got.lat) || !Number.isFinite(got.lon)) {
      failures.push(`${hex} (${csExp}): missing position in readsb (msgs=${got.messages})`);
      continue;
    }
    const posAt = readsbAt - (got.seen_pos ?? 0) * 1000;
    const truthAtPos = traffic.snapshot(posAt).find((a) => a.hex.toLowerCase() === hex) ?? truth;
    const fix = toFix(truthAtPos, NO_GEOID);
    const expPos = fix ? reckon(fix, posAt) : truthAtPos;
    const posErr = distance(expPos, got);
    posErrors.push(posErr);
    if (posErr > 100) failures.push(`${hex} (${csExp}): position off by ${posErr.toFixed(1)} m`);

    const altErr = got.alt_baro != null ? Math.abs(got.alt_baro - truthAtPos.alt_baro) : Infinity;
    altErrors.push(altErr);
    // Allow 100 ft margin for climbing/descending planes between truth snapshot and readsb position time.
    if (altErr > 100) failures.push(`${hex} (${csExp}): alt_baro expected ${truthAtPos.alt_baro}, got ${got.alt_baro}`);

    const gsErr = got.gs != null ? Math.abs(got.gs - truth.gs) : Infinity;
    gsErrors.push(gsErr);
    if (gsErr > 3) failures.push(`${hex} (${csExp}): gs expected ${truth.gs.toFixed(1)}, got ${got.gs}`);

    const velAt = readsbAt - (got.seen ?? 0) * 1000;
    const truthAtVel = traffic.snapshot(velAt).find((a) => a.hex.toLowerCase() === hex) ?? truth;
    const trkErr = got.track != null ? Math.abs(((got.track - truthAtVel.track + 540) % 360) - 180) : Infinity;
    trackErrors.push(trkErr);
    // Turning aircraft (1.5 deg/s) can differ slightly if velocity frame is a couple seconds old.
    if (trkErr > 5) failures.push(`${hex} (${csExp}): track expected ${truthAtVel.track.toFixed(1)}, got ${got.track}`);
  }

  let muteMatched = 0;
  for (const ant of expectedMute) {
    const got = readsbByHex.get(ant.hex.toLowerCase());
    if (got && got.alt_baro != null) muteMatched++;
  }

  const stat = (arr) => {
    if (!arr.length) return { med: 0, max: 0 };
    const s = [...arr].sort((a, b) => a - b);
    return { med: s[Math.floor(s.length / 2)], max: s[s.length - 1] };
  };
  const pe = stat(posErrors), ae = stat(altErrors), ge = stat(gsErrors), te = stat(trackErrors);

  console.log(`readsb messages: ${json.messages}, aircraft in json: ${json.aircraft.length}`);
  console.log(`ADS-B planes checked: ${expectedAdsb.length} (+${justEntered.length} just entered with <12 msgs), matched: ${matched}/${expectedAdsb.length}, callsigns ok: ${callsignOk}/${expectedAdsb.length}`);
  console.log(`position error: median ${pe.med.toFixed(1)} m, max ${pe.max.toFixed(1)} m`);
  console.log(`altitude error: median ${ae.med.toFixed(0)} ft, max ${ae.max.toFixed(0)} ft`);
  console.log(`ground speed error: median ${ge.med.toFixed(2)} kt, max ${ge.max.toFixed(2)} kt`);
  console.log(`track error: median ${te.med.toFixed(2)} deg, max ${te.max.toFixed(2)} deg`);
  console.log(`Mode S (non-ADS-B) planes heard: ${expectedMute.length}, seen in readsb with altitude: ${muteMatched}/${expectedMute.length}`);

  if (failures.length) {
    console.error(`\n${failures.length} mismatch(es):`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log('\nPASS: all ADS-B planes decoded by readsb match within tolerances.');
  }
} finally {
  if (timer) clearInterval(timer);
  proc.kill();
  await proc.exited;
  beast.stop();
  rmSync(dir, { recursive: true, force: true });
}
