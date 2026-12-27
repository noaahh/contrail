import { expect, test } from 'bun:test';
import { apiUrl, createApi } from './api.js';

const { watchAircraft } = createApi();

test('defaults to the same-origin server', () => {
  expect(apiUrl('/api/aircraft')).toBe('/api/aircraft');
});

test('a separately hosted server is addressed by its origin', () => {
  expect(apiUrl('/api/aircraft', 'https://planes.example.com')).toBe('https://planes.example.com/api/aircraft');
  expect(apiUrl('/api/aircraft', 'http://192.168.1.5:5173/')).toBe('http://192.168.1.5:5173/api/aircraft');
});

test('rejects credentials, non-network schemes, and ambiguous server paths', () => {
  for (const origin of ['file:///app', 'ftp://example.com', 'https://user:secret@example.com',
    'https://example.com/api', 'https://example.com?token=abc', 'https://example.com/#feed']) {
    expect(() => apiUrl('/api/aircraft', origin)).toThrow();
  }
});

// A stand-in EventSource: the test plays the server.
class FakeSource {
  static last;
  constructor(url) { this.url = url; this.readyState = 0; this.on = {}; FakeSource.last = this; }
  addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
  emit(type, data) { if (type === 'open') this.readyState = 1; for (const fn of this.on[type] ?? []) fn({ data: JSON.stringify(data) }); }
  close() { this.readyState = 2; this.closed = true; }
}

test('watchAircraft: snapshots from the stream, airports merged in', () => {
  const got = [], controller = new AbortController();
  watchAircraft({ signal: controller.signal, isActive: () => true, onData: (d) => got.push(d), EventSource: FakeSource, read: () => Promise.reject() });
  const es = FakeSource.last;
  expect(es.url).toBe('/api/stream');
  es.emit('open');
  es.emit('airports', [{ icao: 'LSZH' }]);
  es.emit('snapshot', { now: 1, ac: [{ hex: 'a' }], sources: [] });
  expect(got).toEqual([{ airports: [{ icao: 'LSZH' }], now: 1, ac: [{ hex: 'a' }], sources: [] }]);
  controller.abort();
  expect(es.closed).toBe(true);
});

test('watchAircraft: away from home, the stream asks for that place', () => {
  const controller = new AbortController();
  watchAircraft({ signal: controller.signal, isActive: () => true, onData() {}, place: { lat: 46.20441, lon: 6.14321 }, EventSource: FakeSource, read: () => Promise.reject() });
  expect(FakeSource.last.url).toBe('/api/stream?lat=46.20441&lon=6.14321');
  controller.abort();
});

test('watchAircraft: falls back to polling when the stream cannot connect', async () => {
  const got = [], controller = new AbortController();
  let reads = 0;
  watchAircraft({
    signal: controller.signal, isActive: () => true, onData: (d) => got.push(d), EventSource: FakeSource,
    read: async () => ({ now: ++reads, ac: [], sources: [], airports: [] }),
  });
  const es = FakeSource.last;
  es.readyState = 2;
  for (const fn of es.on.error) fn({});
  expect(es.closed).toBe(true);
  await Bun.sleep(10);
  expect(got.map((d) => d.now)).toEqual([1]);
  controller.abort();
});
