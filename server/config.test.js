import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AUTO_AIRPORTS, ConfigError, DEFAULTS, loadConfig, nearHomeNm, publicConfig, validateConfig } from './config.js';

const tmp = mkdtempSync(join(tmpdir(), 'plane-gazing-config-'));
const file = (name, content) => {
  const path = join(tmp, name);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
};
const errorOf = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ConfigError, e); return e.message; } assert.fail('no error'); };

test('config.example.json is valid and matches the built-in defaults', async () => {
  const example = await Bun.file(new URL('../config.example.json', import.meta.url)).json();
  assert.deepEqual(validateConfig(example), validateConfig({}));
  assert.deepEqual(validateConfig({}).map, DEFAULTS.map);
  assert.deepEqual(validateConfig({}).elevation, DEFAULTS.elevation);
});

test('missing pieces are filled in; the eye is 1.7 m up by default', () => {
  const c = validateConfig({ location: { lat: 46, lon: 7 }, map: { style: 'https://tiles.example/style.json' } });
  assert.deepEqual(c.location, { lat: 46, lon: 7, alt: 0, altGiven: false, eyeHeightM: 1.7 });
  assert.equal(c.radiusNm, 60);
  assert.equal(c.map.style, 'https://tiles.example/style.json');
  assert.equal(c.map.darkStyle, 'https://tiles.example/style.json'); // your own style, day and night
  assert.deepEqual(validateConfig({}).map, DEFAULTS.map);
  assert.equal(validateConfig({ location: { lat: 46, lon: 7, eyeHeightM: 12, alt: 500 } }).location.eyeHeightM, 12);
  assert.deepEqual(validateConfig({ map: null }).map, { style: null, darkStyle: null });
});

test('bad values fail with every problem named', () => {
  const msg = errorOf(() => validateConfig({
    location: { lat: 95, lon: 'x', eyeHeightM: -2 }, radiusNm: 400, blocked: [[0, 10]],
    elevation: { url: 'https://t.example/tiles', tileSize: 300 }, map: { style: 'ftp://x', layers: [] },
    airports: [{ icao: 'zrh', name: 'Zurich', elevFt: 1417, runways: [{ id: '14', lat: 47, lon: 8, hdg: 137 }], landingOptions: ['28'] }],
  }, 'test.json'));
  for (const part of ['test.json is invalid', 'location.lat', 'location.lon', 'location.eyeHeightM', 'radiusNm', 'blocked[0]',
    'elevation.url', 'elevation.tileSize', 'map.style', 'map.layers', 'airports[0].icao', 'airports[0].landingOptions']) {
    assert.ok(msg.includes(part), `${part} missing from:\n${msg}`);
  }
});

test('an old config with the 3D view\'s map keys still loads, with one note', () => {
  const old = {
    location: { lat: 46.5, lon: 7.5 },
    map: {
      baseImagery: { url: 'https://tiles.example/{z}/{y}/{x}.jpg', maximumLevel: 14, credit: 'x' },
      terrain: { url: 'https://3d.example/terrain/', datum: 'geoid' },
      imagery: [{ url: 'https://wmts.example/{z}/{x}/{y}.jpeg', rectangle: [5.9, 45.8, 10.5, 47.85] }],
      buildings: { url: 'https://3d.example/tileset.json', clearRadiusM: 40, datum: 'geoid' },
    },
  };
  const warnings = [];
  const c = validateConfig(old, 'config', warnings);
  assert.deepEqual(c.map, DEFAULTS.map);
  assert.deepEqual(c.elevation, DEFAULTS.elevation);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /map\.baseImagery, map\.imagery, map\.terrain, map\.buildings are from the 3D view and no longer used/);
  // A Terrarium terrain was an elevation source already: it stays one.
  const t = validateConfig({ map: { terrain: { type: 'terrarium', url: 'https://t.example/{z}/{x}/{y}.png', tileSize: 256, datum: 'ellipsoid' } } }, 'config', []).elevation;
  assert.deepEqual([t.url, t.tileSize, t.datum], ['https://t.example/{z}/{x}/{y}.png', 256, 'ellipsoid']);
  assert.equal(validateConfig({ map: { terrain: null } }, 'config', []).elevation, null);
  const loaded = loadConfig({ PLANE_GAZING_CONFIG: file('old.json', old) });
  assert.equal(loaded.warnings.length, 1);
});

test('elevation: keyless Terrarium tiles above sea level by default, null for a flat horizon', () => {
  const t = validateConfig({}).elevation;
  assert.equal(t.datum, 'geoid');
  assert.match(t.url, /\{z\}.*\{x\}.*\{y\}/);
  assert.equal(validateConfig({ elevation: null }).elevation, null);
  const aws = validateConfig({ elevation: { url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png' } }).elevation;
  assert.deepEqual([aws.tileSize, aws.maximumLevel, aws.datum], [256, 12, 'geoid']);
  assert.match(errorOf(() => validateConfig({ elevation: { url: 'https://t.example/{z}/{x}/{y}.png', datum: 'msl' } })), /elevation\.datum must be one of: ellipsoid, geoid/);
  assert.match(errorOf(() => validateConfig({ elevation: { url: 'https://t.example/{z}/{x}/{y}.png', maximumLevel: 25 } })), /elevation\.maximumLevel/);
});

test('airports default to landing on any runway and no concept names', () => {
  const [ap] = validateConfig({ airports: [{ icao: 'LFSB', name: 'Basel', elevFt: 885, runways: [{ id: '15', lat: 47.6, lon: 7.5, hdg: 155 }] }] }).airports.list;
  assert.deepEqual(ap.landingOptions, ['15']);
  assert.deepEqual(ap.concepts, {});
});

test('airports: "auto" and the object form, with defaults; a list stays manual', () => {
  const auto = validateConfig({ airports: 'auto' }).airports;
  assert.deepEqual(auto, { auto: AUTO_AIRPORTS, list: [] });
  assert.deepEqual(validateConfig({}).airports, auto);
  const c = validateConfig({ airports: { auto: true, maxDistanceNm: 25, types: ['small_airport'], max: 2, overrides: [{ icao: 'XABC', concepts: { 27: 'West' } }] } }).airports;
  assert.deepEqual(c.auto, { maxDistanceNm: 25, types: ['small_airport'], max: 2 });
  assert.deepEqual(c.list, [{ icao: 'XABC', concepts: { 27: 'West' } }]);
  assert.deepEqual(validateConfig({ airports: [] }).airports, { auto: null, list: [] });
  assert.equal(publicConfig(validateConfig({})).airports.length, 0); // found later, not in the config
  assert.equal(publicConfig(validateConfig({})).exampleLocation, true, 'no location set: the app says so');
  assert.equal(publicConfig(validateConfig({ location: { lat: 10, lon: 20 } })).exampleLocation, false);
});

test('airports: bad auto options and overrides are named', () => {
  const msg = errorOf(() => validateConfig({ airports: { auto: true, maxDistanceNm: 0, types: ['heliport'], max: 1.5, radius: 3,
    overrides: [{ icao: 'XABC', landingOptions: '27' }, { icao: 'XABC', runways: [{ id: '09' }] }, { name: 'No code' }] } }));
  for (const part of ['airports.maxDistanceNm', 'airports.types', 'airports.max', 'airports.radius is not an option',
    'airports.overrides[0].landingOptions', 'airports.overrides[1].runways[0]', 'airports.overrides[1].icao "XABC" is listed twice',
    'airports.overrides[2].icao']) {
    assert.ok(msg.includes(part), `${part} missing from:\n${msg}`);
  }
  assert.match(errorOf(() => validateConfig({ airports: { auto: false } })), /airports must be "auto"/);
  assert.match(errorOf(() => validateConfig({ airports: 'nearby' })), /airports must be "auto"/);
});

test('dataDir: relative to the project root', () => {
  assert.equal(validateConfig({}).dataDir, new URL('../data', import.meta.url).pathname);
  assert.equal(validateConfig({ dataDir: '/var/lib/plane-gazing' }).dataDir, '/var/lib/plane-gazing');
  assert.match(errorOf(() => validateConfig({ dataDir: '' })), /dataDir/);
});

test('loadConfig: file from PLANE_GAZING_CONFIG, env overrides, clear errors', () => {
  const path = file('ok.json', { location: { lat: 46.5, lon: 7.5, alt: 600 }, radiusNm: 40 });
  const c = loadConfig({ PLANE_GAZING_CONFIG: path, RADIUS_NM: '25', HOME_LAT: '46.6' });
  assert.equal(c.file, path);
  assert.deepEqual(c.location, { lat: 46.6, lon: 7.5, alt: 600, altGiven: true, eyeHeightM: 1.7 });
  assert.equal(c.radiusNm, 25);

  assert.match(errorOf(() => loadConfig({ PLANE_GAZING_CONFIG: join(tmp, 'nope.json') })), /no such file/);
  assert.match(errorOf(() => loadConfig({ PLANE_GAZING_CONFIG: file('broken.json', '{ "radiusNm": ') })), /broken\.json/);
  assert.match(errorOf(() => loadConfig({ PLANE_GAZING_CONFIG: path, RADIUS_NM: 'far' })), /RADIUS_NM=far is not a number/);
});

test('env alone can place home; it does not inherit the example height', () => {
  const c = loadConfig({ PLANE_GAZING_CONFIG: file('empty.json', {}), HOME_LAT: '46.9', HOME_LON: '7.4' });
  assert.deepEqual(c.location, { lat: 46.9, lon: 7.4, alt: 0, altGiven: false, eyeHeightM: 1.7 });
});

test('the browser gets location, radius, the near-home distance, blocked sectors, elevation, map, runways and the example and simulated flags only', () => {
  const c = validateConfig({ airports: [{ icao: 'LFSB', name: 'Basel', elevFt: 885, runways: [{ id: '15', lat: 47.6, lon: 7.5, hdg: 155 }] }] });
  const pub = publicConfig({ ...c, file: '/secret/config.json' });
  assert.deepEqual(Object.keys(pub).sort(), ['airports', 'blocked', 'elevation', 'exampleLocation', 'location', 'map', 'nearHomeNm', 'push', 'radiusNm', 'simulated', 'timeZone']);
  assert.equal(pub.nearHomeNm, 15, 'a quarter of the radius');
  assert.equal(publicConfig(validateConfig({ radiusNm: 100 })).nearHomeNm, nearHomeNm({ radiusNm: 100 }));
  assert.deepEqual(pub.location, { lat: 47.3779, lon: 8.5403, alt: null, eyeHeightM: 1.7 });
  assert.equal(publicConfig(validateConfig({ location: { lat: 1, lon: 2, alt: 400 } })).location.alt, 400);
  assert.deepEqual(Object.keys(pub.airports[0]).sort(), ['icao', 'name', 'runways']);
});

test('sources: defaults per kind, ids from the kind or host name, unique', () => {
  const c = validateConfig({ sources: [
    { kind: 'readsb', url: 'http://pi.local:8080' },
    { kind: 'readsb', path: '/run/readsb/aircraft.json', own: false },
    { kind: 'adsb-api' },
    { kind: 'adsb-api', url: 'https://api.airplanes.live/v2', intervalMs: 15000 },
  ] });
  assert.deepEqual(c.sources.map((s) => [s.id, s.kind, s.own, s.intervalMs]), [
    ['local', 'readsb', true, 1000],
    ['local-2', 'readsb', false, 1000],
    ['adsb.lol', 'adsb-api', false, 10000],
    ['airplanes.live', 'adsb-api', false, 15000],
  ]);
  assert.equal(c.sources[2].url, 'https://api.adsb.lol/v2');
});

test('sources: bad entries are named', () => {
  const msg = errorOf(() => validateConfig({ sources: [
    { kind: 'dump978' }, { kind: 'readsb' }, { kind: 'readsb', url: 'http://a', path: '/b' },
    { kind: 'adsb-api', intervalMs: 100 }, { kind: 'adsb-api', id: 'adsb.lol' },
  ] }));
  for (const part of ['sources[0].kind', 'sources[1] needs either url', 'sources[2] needs either url', 'sources[3].intervalMs', 'sources[4].id "adsb.lol" is used twice']) {
    assert.ok(msg.includes(part), `${part} missing from:\n${msg}`);
  }
  assert.match(errorOf(() => validateConfig({ sources: [] })), /at least one/);
});

test('ADSB_LOCAL and ADSB_UPSTREAM still work when the config lists no sources', () => {
  const none = file('no-sources.json', {});
  const ids = (env) => loadConfig({ PLANE_GAZING_CONFIG: none, ...env }).sources.map((s) => `${s.id} ${s.kind} ${s.url}`);
  assert.deepEqual(ids({}), ['adsb.lol adsb-api https://api.adsb.lol/v2']);
  assert.deepEqual(ids({ ADSB_LOCAL: 'http://raspberrypi.local:8080' }),
    ['local readsb http://raspberrypi.local:8080', 'adsb.lol adsb-api https://api.adsb.lol/v2']);
  assert.deepEqual(ids({ ADSB_UPSTREAM: 'https://api.airplanes.live/v2' }), ['airplanes.live adsb-api https://api.airplanes.live/v2']);

  const listed = file('sources.json', { sources: [{ kind: 'adsb-api' }] });
  const c = loadConfig({ PLANE_GAZING_CONFIG: listed, ADSB_LOCAL: 'http://raspberrypi.local:8080' });
  assert.deepEqual(c.sources.map((s) => s.id), ['adsb.lol']);
  assert.match(c.warnings[0], /ignored/);
});

test('the browser never sees the sources', () => {
  const c = validateConfig({ sources: [{ kind: 'readsb', url: 'http://user:pw@pi.local', frames: 'tcp://pi.local:30005' }] });
  const pub = publicConfig(c);
  assert.equal('sources' in pub, false);
  assert.equal(JSON.stringify(pub).includes('30005'), false);
});

test('sources.frames: optional tcp://host:port for readsb only, and SIMULATE derives port+1', () => {
  const c = validateConfig({ sources: [{ kind: 'readsb', url: 'http://pi.local:8080', frames: 'tcp://pi.local:30005' }] });
  assert.equal(c.sources[0].frames, 'tcp://pi.local:30005');
  const msg = errorOf(() => validateConfig({ sources: [
    { kind: 'readsb', url: 'http://pi.local:8080', frames: 'http://pi.local:30005' },
    { kind: 'readsb', url: 'http://pi.local:8080', frames: 'tcp://pi.local' },
    { kind: 'readsb', url: 'http://pi.local:8080', frames: 'tcp://pi.local:99999' },
    { kind: 'adsb-api', frames: 'tcp://pi.local:30005' },
  ] }));
  for (const part of [
    'sources[0].frames must be a tcp://host:port',
    'sources[1].frames must be a tcp://host:port',
    'sources[2].frames must be a tcp://host:port',
    'sources[3].frames is only for readsb',
  ]) assert.ok(msg.includes(part), `${part} missing from:\n${msg}`);

  const sim = loadConfig({ PLANE_GAZING_CONFIG: file('sim-frames.json', {}), SIMULATE: 'http://localhost:8099' });
  assert.equal(sim.sources[0].frames, 'tcp://localhost:8100');
  assert.equal(sim.sources[1].frames, undefined);
});

test('history, lookups and source idle policy: defaults and checks', () => {
  const c = validateConfig({ sources: [{ kind: 'readsb', url: 'http://pi.local' }, { kind: 'adsb-api', apiKey: 'k' }] });
  assert.deepEqual(c.history, { passKm: 8, minElevDeg: 10, retainDays: null });
  assert.equal(c.lookup.url, 'https://api.adsbdb.com/v0');
  assert.deepEqual(c.sources.map((s) => s.whenIdle), ['poll', 'pause']);
  assert.equal(validateConfig({ lookup: { url: null } }).lookup.url, null);
  assert.equal(JSON.stringify(publicConfig(c)).includes('"k"'), false, 'the API key stays on the server');
  const msg = errorOf(() => validateConfig({ history: { passKm: 0, retainDays: -1 }, lookup: { url: 'ftp://x' }, sources: [{ kind: 'adsb-api', whenIdle: 'sometimes', apiKey: 3 }] }));
  for (const part of ['history.passKm', 'history.retainDays', 'lookup.url', 'sources[0].whenIdle', 'sources[0].apiKey']) assert.ok(msg.includes(part), `${part} missing from:\n${msg}`);
});

test('DATA_DIR moves the state out of the project', () => {
  const c = loadConfig({ PLANE_GAZING_CONFIG: file('datadir.json', {}), DATA_DIR: '/var/lib/contrail' });
  assert.equal(c.dataDir, '/var/lib/contrail');
});

test('apns: off by default, checked when set, the key read from its file, from config or env', () => {
  assert.equal(validateConfig({}).apns, null);
  const pem = (type, opts) => generateKeyPairSync(type, opts).privateKey.export({ type: 'pkcs8', format: 'pem' });
  const ids = { keyId: 'ABCDE12345', teamId: 'TEAM123456', bundleId: 'ch.example.contrail' };
  const good = file('good.p8', pem('ec', { namedCurve: 'prime256v1' }));
  const c = loadConfig({ PLANE_GAZING_CONFIG: file('apns.json', { apns: { ...ids, keyFile: good } }) });
  assert.equal(c.apns.key.asymmetricKeyType, 'ec');
  const { alerts, ...push } = publicConfig(c).push;
  assert.deepEqual(push, { apns: true, web: false, vapidPublicKey: null });
  assert.ok(!/ABCDE12345|TEAM123456|\.p8/.test(JSON.stringify(publicConfig(c))));
  const env = { PLANE_GAZING_CONFIG: file('no-apns.json', {}), APNS_KEY_FILE: good, APNS_KEY_ID: ids.keyId, APNS_TEAM_ID: ids.teamId, APNS_BUNDLE_ID: ids.bundleId };
  assert.deepEqual(loadConfig(env).apns, c.apns);
  assert.equal(loadConfig({ ...env, APNS_KEY_FILE: good, PLANE_GAZING_CONFIG: file('ids.json', { apns: ids }) }).apns.keyFile, good);

  assert.match(errorOf(() => loadConfig({ ...env, APNS_KEY_FILE: join(tmp, 'none.p8') })), /apns\.keyFile: ENOENT/);
  assert.match(errorOf(() => loadConfig({ ...env, APNS_KEY_FILE: file('junk.p8', 'junk') })), /apns\.keyFile/);
  assert.match(errorOf(() => loadConfig({ ...env, APNS_KEY_FILE: file('p384.p8', pem('ec', { namedCurve: 'secp384r1' })) })), /not a P-256/);
  const msg = errorOf(() => validateConfig({ apns: { keyId: 'short', teamId: 5, bundleId: 'a b', host: 'x' } }));
  for (const part of ['apns.keyFile', 'apns.keyId', 'apns.teamId', 'apns.bundleId', 'apns.host']) assert.ok(msg.includes(part), part);
  assert.match(errorOf(() => validateConfig({ apns: true })), /apns must be an object/);
});

test('home\'s time zone: the server\'s own unless set, told to the clients with what an alert can be', () => {
  assert.equal(validateConfig({}).timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const pub = publicConfig(validateConfig({ timeZone: 'America/New_York' }));
  assert.equal(pub.timeZone, 'America/New_York');
  assert.deepEqual(Object.keys(pub.push.alerts), ['defaults', 'ranges', 'choices']);
  assert.equal(pub.push.alerts.defaults.quietHours.timeZone, 'America/New_York');
  for (const timeZone of ['Mars/Olympus', '+02:00', 5]) assert.match(errorOf(() => validateConfig({ timeZone })), /timeZone must be/);
});

test('webPush: on with a neutral contact, off with null, the contact checked', () => {
  assert.deepEqual(validateConfig({}).webPush, { contact: 'mailto:admin@example.com' });
  assert.equal(validateConfig({ webPush: null }).webPush, null);
  assert.equal(validateConfig({ webPush: { contact: 'https://sky.example/contact' } }).webPush.contact, 'https://sky.example/contact');
  for (const contact of ['admin@example.com', 'mailto: <a@b.c>', 'mailto:nobody', 'http://sky.example', '', 5]) assert.match(errorOf(() => validateConfig({ webPush: { contact } })), /webPush\.contact/, `${contact}`);
  assert.match(errorOf(() => validateConfig({ webPush: { key: 1 } })), /webPush\.key/);
  assert.match(errorOf(() => validateConfig({ webPush: true })), /webPush must be/);
  assert.ok(!JSON.stringify(publicConfig(validateConfig({}))).includes('admin@'));
});
