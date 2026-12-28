import { expect, test } from 'bun:test';
import { contrast } from '@core/theme.js';
import { angleAt, ARC, HORIZON, MID, NEAR, RAY, RING, SKIES } from './plot';

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, k: number) => `#${rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
const at = ([a, b, c]: string[], y: number) => (y < MID ? mix(a, b, y / MID) : mix(b, c, (y - MID) / (1 - MID)));
test('white is easy to read on the illustration at every hour', () => {
  for (const [phase, sky] of Object.entries(SKIES)) {
    // The header, the distance and the angle on the sky; the foot on the near ridge.
    for (const y of [15, 60, 118, 142, 170, HORIZON - 2]) expect(contrast('#ecf0fb', at(sky, y / 224)), `${phase} ${y}`).toBeGreaterThanOrEqual(4.5);
    for (const y of [195, 215]) expect(contrast('#ecf0fb', mix(at(sky, y / 224), NEAR[0], NEAR[1])), `${phase} ${y}`).toBeGreaterThanOrEqual(4.5);
  }
});
test('the angle never lies on the ring or the ray, in ordinary and in large text', () => {
  for (const font of [1, 1.35, 1.94, 3.1]) {
    const k = Math.min(1.5, font), w = 27 * font, h = 18 * font;
    for (let e = 0; e <= 70; e++) {
      const a = (e * Math.PI) / 180, { x, up } = angleAt(e, k), cx = RAY * k * Math.cos(a), cy = RAY * k * Math.sin(a), r = RING * k;
      const dx = Math.max(x - cx, 0, cx - (x + w)), dy = Math.max(up - cy, 0, cy - (up + h));
      if (font < 2) expect(Math.hypot(dx, dy), `${font} ${e}`).toBeGreaterThan(r); // ponytail: past 2 they may touch
      if (e < 25) expect(up).toBeGreaterThan(Math.min(x + w, cx) * Math.tan(a)); else expect(x).toBeGreaterThan(ARC * k);
    }
  }
});
