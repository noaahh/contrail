import { describe, expect, test } from 'bun:test';
import { encodeBeast, encodeIdentity, encodeAllCall } from '../bench/frames.js';
import { createBeastServer } from '../bench/receiver.js';
import { beastByteToLevel, createBeastParser, createFrames } from './beast.js';

const waitFor = async (fn, ms = 2000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(10)) if (fn()) return;
  throw new Error('timed out');
};

describe('Beast binary parser', () => {
  test('decodes types 1, 2 and 3, timestamps, signal levels and 0x1a escaping', () => {
    const modeAc = new Uint8Array([0x1a, 0x2b]);
    const shortFrame = encodeAllCall({ hex: '4b1805' });
    // Put 0x1a into payload explicitly to test escaping in all positions
    const longWith1a = new Uint8Array([0x8d, 0x1a, 0x40, 0xd6, 0x1a, 0x1a, 0xc3, 0x71, 0xc3, 0x2c, 0xe0, 0x57, 0x60, 0x1a]);
    // Signal byte 0x1a (= 26 -> -19.8 dBFS) and timestamp containing 0x1a bytes (0x001a1a1a001a / 12000)
    const ts1aMs = 0x001a1a1a001a / 12000;
    const chunks = [
      encodeBeast(modeAc, 1000, -10),
      encodeBeast(shortFrame, ts1aMs, -19.8),
      encodeBeast(longWith1a, 2500, -3.5),
    ];
    const stream = Buffer.concat(chunks);

    // Feed whole stream AND 1 byte at a time: both must produce identical frames.
    const whole = [], byteByByte = [];
    createBeastParser((f) => whole.push(f)).push(stream);
    const p1 = createBeastParser((f) => byteByByte.push(f));
    for (let i = 0; i < stream.length; i++) p1.push(stream.subarray(i, i + 1));

    expect(byteByByte).toEqual(whole);
    expect(whole.length).toBe(3);
    expect(whole[0]).toMatchObject({ type: '1', hex: '1a2b', timestamp: 12000000, level: -10 });
    expect(whole[1].type).toBe('2');
    expect(whole[1].hex.length).toBe(14);
    expect(whole[1].signal).toBe(0x1a);
    expect(whole[1].level).toBe(-19.8);
    expect(whole[2]).toMatchObject({
      type: '3',
      hex: '8d1a40d61a1ac371c32ce057601a',
      timestamp: 30000000,
      level: -3.5,
    });
  });

  test('resynchronises after leading garbage, bad escape and truncated frames', () => {
    const good1 = encodeBeast(encodeIdentity({ hex: '4840d6', flight: 'KLM1023 ' }), 5000, -12.3);
    const good2 = encodeBeast(encodeAllCall({ hex: '4b1805' }), 6000, -21.0);
    const garbage = new Uint8Array([0xff, 0x00, 0x1a, 0x99, 0x1a, 0x1a]); // stray bytes + invalid type + double 0x1a
    const truncated = good1.subarray(0, 8); // cut off mid-body right before good2 starts with 0x1a 0x32
    const combined = Buffer.concat([garbage, truncated, good2, new Uint8Array([0x1a, 0x33, 1, 2, 0x1a, 0x77]), good1]);

    const got = [];
    const p = createBeastParser((f) => got.push(f));
    // Split at every 3 bytes to stress boundary handling
    for (let i = 0; i < combined.length; i += 3) p.push(combined.subarray(i, i + 3));

    expect(got.length).toBe(2);
    expect(got[0].type).toBe('2');
    expect(got[0].hex.slice(2, 8)).toBe('4b1805');
    expect(got[1].type).toBe('3');
    expect(got[1].hex.slice(2, 8)).toBe('4840d6');
  });

  test('beastByteToLevel converts signal byte with one decimal and null for 0', () => {
    expect(beastByteToLevel(0)).toBeNull();
    expect(beastByteToLevel(255)).toBe(0);
    expect(beastByteToLevel(26)).toBe(-19.8);
    expect(beastByteToLevel(1)).toBe(-48.1);
  });
});

describe('createFrames TCP client', () => {
  test('connects only while somebody listens, receives frames, disconnects on unsubscribe', async () => {
    const server = createBeastServer({ port: 0 });
    const client = createFrames({ url: `tcp://127.0.0.1:${server.port}`, minBackoffMs: 50 });
    try {
      await Bun.sleep(40);
      expect(server.clients()).toBe(0); // idle: no TCP connection yet

      const states = [], received = [];
      const unsub = client.subscribe((f) => received.push(f), (s) => states.push(s));
      await waitFor(() => states.includes('open') && server.clients() === 1);

      const bytes = encodeIdentity({ hex: '4840d6', flight: 'KLM1023 ' });
      server.send([{ bytes, t: Date.now(), level: -15.4 }]);
      await waitFor(() => received.length === 1);
      expect(received[0].hex.slice(2, 8)).toBe('4840d6');
      expect(received[0].level).toBeCloseTo(-15.4, 0);
      expect(typeof received[0].t).toBe('number');

      unsub();
      await waitFor(() => server.clients() === 0);
      expect(client.listeners()).toBe(0);
    } finally {
      client.close();
      server.stop();
    }
  });

  test('reconnects with backoff after server goes away and comes back', async () => {
    let server = createBeastServer({ port: 0 });
    const port = server.port;
    const client = createFrames({ url: `tcp://127.0.0.1:${port}`, minBackoffMs: 40, maxBackoffMs: 120 });
    try {
      const states = [], received = [];
      const unsub = client.subscribe((f) => received.push(f), (s) => states.push(s));
      await waitFor(() => states.at(-1) === 'open');

      server.stop();
      await waitFor(() => states.at(-1) === 'lost');

      server = createBeastServer({ port });
      await waitFor(() => states.at(-1) === 'open');

      server.send([{ bytes: encodeAllCall({ hex: '4b1805' }), t: Date.now(), level: -18.0 }]);
      await waitFor(() => received.length === 1);
      expect(received[0].hex.slice(2, 8)).toBe('4b1805');
      unsub();
    } finally {
      client.close();
      server.stop();
    }
  });
});
