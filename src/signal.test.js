import { describe, expect, test } from 'bun:test';
import { anySignal, timeoutSignal } from './signal.js';

describe('signal', () => {
  test('anySignal aborts when any input aborts, with or without native AbortSignal.any', () => {
    const saved = AbortSignal.any;
    for (const native of [true, false]) {
      if (!native) AbortSignal.any = undefined;
      try {
        const a = new AbortController(), b = new AbortController();
        const combined = anySignal([a.signal, b.signal]);
        expect(combined.aborted).toBe(false);
        b.abort('done');
        expect(combined.aborted).toBe(true);
        expect(combined.reason).toBe('done');

        const already = new AbortController();
        already.abort('early');
        const c2 = anySignal([new AbortController().signal, already.signal]);
        expect(c2.aborted).toBe(true);
        expect(c2.reason).toBe('early');
      } finally {
        AbortSignal.any = saved;
      }
    }
  });

  test('timeoutSignal aborts after ms without native AbortSignal.timeout', async () => {
    const saved = AbortSignal.timeout;
    AbortSignal.timeout = undefined;
    try {
      const s = timeoutSignal(15);
      expect(s.aborted).toBe(false);
      await new Promise((r) => setTimeout(r, 40));
      expect(s.aborted).toBe(true);
      expect(s.reason?.name).toBe('TimeoutError');
    } finally {
      AbortSignal.timeout = saved;
    }
  });
});
