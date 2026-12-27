import { expect, test } from 'bun:test';
import { palette, prepare, skyColor, skyTexture, TEX } from './sky-color.js';
import { phaseOf } from './theme.js';

const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const at = (sunAlt, az, el, moon) => skyColor(prepare({ sun: { alt: sunAlt, az: 250 }, moon }), az, el);

test('day is blue overhead, night is dark, by the same phases as the overlay', () => {
  const day = at(40, 0, 80), night = at(-25, 0, 80);
  expect(phaseOf(40)).toBe('day'); expect(phaseOf(-25)).toBe('night');
  expect(day[2]).toBeGreaterThan(day[0] + 0.25);
  expect(lum(night)).toBeLessThan(0.04);
  // Zenith brightness only falls as the sun goes down, through every phase.
  let last = Infinity;
  for (let a = 30; a >= -20; a -= 0.5) { const l = lum(at(a, 0, 90)); expect(l).toBeLessThanOrEqual(last + 1e-9); last = l; }
});

// A tenth of a degree is 24 s of sunset; the colours there change by a few levels at most.
test('no visible jumps as the sun moves a tenth of a degree, anywhere in the sky', () => {
  for (let a = 20; a >= -20; a -= 0.1) for (const [az, el] of [[250, 1], [70, 8], [250, 30], [0, 89]]) {
    const p = at(a, az, el), q = at(a - 0.1, az, el);
    expect(Math.max(...p.map((v, i) => Math.abs(v - q[i])))).toBeLessThan(5 / 255);
  }
});

test('the glow sits at the true sun azimuth in golden hour and dusk', () => {
  for (const sunAlt of [2, -2, -7]) {
    const toward = at(sunAlt, 250, 2), away = at(sunAlt, 70, 2);
    expect(toward[0] - toward[2]).toBeGreaterThan(away[0] - away[2]);
    expect(toward[0]).toBeGreaterThan(away[0]);
  }
});

test('the horizon is warm in golden hour and the keyframes are continuous', () => {
  const h = palette(1).horizon;
  expect(h[0]).toBeGreaterThan(h[2]);
  const a = palette(6.0001), b = palette(5.9999);
  expect(Math.abs(a.zenith[2] - b.zenith[2])).toBeLessThan(1e-3);
});

test('a bright moon lights the night sky around it, a new moon does not', () => {
  const none = at(-30, 180, 30), full = at(-30, 180, 30, { alt: 30, az: 180, lit: 1 }), thin = at(-30, 180, 30, { alt: 30, az: 180, lit: 0.02 });
  expect(lum(full)).toBeGreaterThan(lum(none) * 2);
  expect(lum(thin) - lum(none)).toBeLessThan(0.005);
});

test('the texture covers the sky densely near the horizon', () => {
  const t = skyTexture({ sun: { alt: 20, az: 180 } });
  expect(t.length).toBe(TEX.W * TEX.H * 4);
  const el = (j) => TEX.lo + TEX.span * (j / (TEX.H - 1)) ** TEX.pow;
  expect(el(TEX.H - 1)).toBeCloseTo(90, 6);
  expect(el(40) - el(39)).toBeLessThan(el(127) - el(126));
});
