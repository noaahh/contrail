// The server's clock. A phone can be minutes off, and every opening is an absolute instant, so all
// times in the app are the server's. A snapshot carries the server's time when it was made; it
// arrives late by however long it travelled, so the largest difference of the last few is closest.
const KEEP = 10;
export type ServerClock = { now(): number; heard(serverNow: number): void };

export function createClock(device: () => number = Date.now): ServerClock {
  let skews: number[] = [], skew = 0;
  return {
    now: () => device() + skew,
    heard(serverNow) {
      if (!Number.isFinite(serverNow)) return;
      const s = serverNow - device();
      // The phone's own clock was set: what was measured before says nothing any more.
      if (skews.length && Math.abs(s - skew) > 60000) skews = [];
      skews = [...skews.slice(1 - KEEP), s];
      skew = Math.max(...skews);
    },
  };
}
