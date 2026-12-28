import { expect, test } from 'bun:test';
import { createClock } from './clock';
import { checkServer, parseServer, readConfig } from './server';
import { eventParser, eventSource } from './stream';

test('a server address: HTTPS, a host and nothing else', () => {
  expect(parseServer('  https://contrail.example.ts.net/  ')).toBe('https://contrail.example.ts.net');
  expect(parseServer('https://contrail.example.ts.net:8443')).toBe('https://contrail.example.ts.net:8443');
  expect(parseServer('HTTPS://Contrail.Example.ts.net//')).toBe('https://contrail.example.ts.net');
  expect(parseServer(' contrail.example.ts.net/ ')).toBe('https://contrail.example.ts.net');
  expect(parseServer('Contrail.example.ts.net:8443')).toBe('https://contrail.example.ts.net:8443');
  for (const bad of ['', '   ', 'contrail', 'http://contrail.example.ts.net:8443', 'contrail.example.ts.net/api', 'me@contrail.example.ts.net', 'mailto:me@x.example', 'http://contrail.example.ts.net', 'https://', 'ftp://x.example',
    'https://a b.example', 'https://me:pw@x.example', 'https://x.example/api', 'https://x.example/?a=1', 'https://x.example/#a', 'javascript:alert(1)']) {
    expect(parseServer(bad)).toBeNull();
  }
});

const config = { location: { lat: 46, lon: 7, alt: null, eyeHeightM: 3 }, radiusNm: 60, blocked: [[10, 20, 5]], elevation: null };
const feed = { now: 1, ac: [], sources: [] };
const api = (c: any, f: any = async () => feed) => () => ({ readConfig: c, readAircraft: f });
test('connecting tells a wrong address from a wrong server from no network', async () => {
  const at = 'https://x.example';
  expect(await checkServer('x', api(async () => config))).toEqual({ ok: false, why: 'address' });
  expect(await checkServer(at, api(async () => config))).toMatchObject({ ok: true, origin: at }); // an empty sky is fine
  expect(await checkServer(at, api(async () => ({ hello: 1 })))).toEqual({ ok: false, why: 'unsupported' });
  expect(await checkServer(at, api(async () => config, async () => ({})))).toEqual({ ok: false, why: 'unsupported' });
  expect(await checkServer(at, api(async () => { throw Object.assign(new Error(), { status: 404 }); }))).toEqual({ ok: false, why: 'unsupported' });
  expect(await checkServer(at, api(async () => JSON.parse('<html>')))).toEqual({ ok: false, why: 'unsupported' });
  expect(await checkServer(at, api(async () => { throw new TypeError('Network request failed'); }))).toEqual({ ok: false, why: 'unreachable' });
  expect(await checkServer(at, api(async () => { throw Object.assign(new Error(), { status: 502 }); }))).toEqual({ ok: false, why: 'unreachable' });
  expect(readConfig({ ...config, location: { lat: 'x' } })).toBeNull();
  expect(readConfig({ ...config, blocked: [[1, 2]] })).toBeNull();
});

test('the server clock: the least delayed snapshot wins, and a clock change starts over', () => {
  let device = 1000000;
  const c = createClock(() => device);
  expect(c.now()).toBe(1000000);
  c.heard(1000000 + 30000 - 900); // 30 s ahead, 900 ms on the way
  c.heard(1000000 + 30000 - 100);
  c.heard(1000000 + 30000 - 4000);
  expect(c.now()).toBe(1029900);
  device -= 3600000;
  c.heard(1030000);
  expect(c.now()).toBe(1030000);
});

test('event stream: chunks cut anywhere, comments, retry', () => {
  const got: [string, string][] = [], retry: number[] = [];
  const feedIn = eventParser((t, d) => got.push([t, d]), (ms) => retry.push(ms));
  const text = 'retry: 3000\n\nevent: airports\ndata: []\n\n: hi\nevent: snapshot\r\ndata: {"a":1}\r\n\r\ndata: x\ndata: y\n\nevent: ping\ndata: 1';
  for (const ch of text) feedIn(ch);
  expect(got).toEqual([['airports', '[]'], ['snapshot', '{"a":1}'], ['message', 'x\ny']]);
  expect(retry).toEqual([3000]);
});

test('event source: opens, delivers, closes for good when refused, and stops when closed', async () => {
  const chunks = ['event: snapshot\nda', 'ta: 1\n\n'].map((s) => new TextEncoder().encode(s));
  const body = () => new ReadableStream({ start(c) { chunks.forEach((x) => c.enqueue(x)); c.close(); } });
  const events: string[] = [];
  const Source = eventSource(async () => ({ ok: true, body: body() })), es = new Source('u');
  for (const t of ['open', 'snapshot', 'error']) es.addEventListener(t, (e) => events.push(t + e.data));
  await Bun.sleep(5);
  expect(events).toEqual(['open', 'snapshot1', 'error']);
  expect(es.readyState).toBe(0); // reconnecting
  es.close();
  const refused = new (eventSource(async () => ({ ok: false, status: 503 })))('u');
  await Bun.sleep(1);
  expect(refused.readyState).toBe(2);
});
