// The colour of the sky in any direction, from the real sun (and moon): a hand-tuned analytic
// model, not physics. Keyframes by sun altitude follow the overlay's phases (theme.js): day above
// 6°, golden hour down to -4°, dusk down to -12°, night below. Between keyframes colours blend, so
// the sky changes smoothly through the evening. Colours are sRGB 0..1.
import { hex } from './theme.js';
const RAD = Math.PI / 180;
const rgb = (h) => hex(h).map((v) => v / 255);

// [sunAlt, zenith, horizon, glow, glow strength, ground (near hills), haze (far hills)]
const KEYS = [
  [90, '#2b62ab', '#b5cde6', '#fffaf0', 0.25, '#2c3a3a', '#8ea6bd'],
  [25, '#2b62ab', '#b0c9e2', '#fff6e6', 0.3, '#2c3a3a', '#8aa2b9'],
  [10, '#2d5f9e', '#b8cadb', '#fff0d8', 0.42, '#2a3436', '#8798ab'],
  [6, '#2e5992', '#c6c6c2', '#ffe1ae', 0.55, '#29303a', '#7f8a9c'],
  [2, '#2b4673', '#e0b38c', '#f8c48c', 0.85, '#232a3a', '#5f6680'],
  [-1, '#1f365f', '#d29a7c', '#ff9f64', 0.95, '#1c2234', '#4f5470'],
  [-4, '#172a4c', '#816c88', '#ea8a5c', 0.72, '#151a2a', '#383c5a'],
  [-8, '#0f1a36', '#3a3a62', '#b8624a', 0.45, '#0d1120', '#262945'],
  [-12, '#0a1128', '#1b1f3c', '#5a3446', 0.18, '#080b16', '#151a30'],
  [-18, '#060a14', '#121829', '#1a1420', 0.04, '#04060b', '#0c111f'],
].map(([alt, ...c]) => ({ alt, zenith: rgb(c[0]), horizon: rgb(c[1]), glow: rgb(c[2]), glowK: c[3], ground: rgb(c[4]), haze: rgb(c[5]) }));

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const sunColor = (sunAlt) => mix([1, 0.62, 0.36], [1, 0.97, 0.9], clamp01((sunAlt + 1) / 12));

// The palette for a sun altitude (deg).
export function palette(sunAlt) {
  if (sunAlt >= KEYS[0].alt) return KEYS[0];
  for (let i = 1; i < KEYS.length; i++) {
    const a = KEYS[i - 1], b = KEYS[i];
    if (sunAlt >= b.alt) {
      const t = smooth((a.alt - sunAlt) / (a.alt - b.alt)), out = { alt: sunAlt };
      for (const k of ['zenith', 'horizon', 'glow', 'ground', 'haze']) out[k] = mix(a[k], b[k], t);
      out.glowK = a.glowK + (b.glowK - a.glowK) * t;
      return out;
    }
  }
  return KEYS.at(-1);
}

// sky: { sun: { alt, az }, moon?: { alt, az, lit } } with a palette added by prepare().
export const prepare = (sky) => ({ ...sky, pal: palette(sky.sun.alt) });

// Angle (rad) between two directions given in degrees.
function apart(az1, el1, az2, el2) {
  const c = Math.sin(el1 * RAD) * Math.sin(el2 * RAD) + Math.cos(el1 * RAD) * Math.cos(el2 * RAD) * Math.cos((az1 - az2) * RAD);
  return Math.acos(Math.max(-1, Math.min(1, c)));
}

// Colour of the sky at azimuth az, elevation el (deg). sky from prepare().
export function skyColor(sky, az, el, out = [0, 0, 0]) {
  const { pal, sun, moon } = sky, h = sun.alt;
  const up = Math.max(el, 0);
  // The bright band along the horizon is wide by day and thin in twilight.
  const H = 10 + clamp01((h + 2) / 20) * 12;
  let c = mix(pal.horizon, pal.zenith, 1 - Math.exp(-up / H));
  // Twilight glow: hugs the horizon around the sun's azimuth. By day, the aureole around the disc.
  const g = apart(az, el, sun.az, Math.max(h, -2)) / RAD;
  const low = clamp01((12 - h) / 14); // 1 when the sun is low
  const glow = pal.glowK * (low * Math.exp(-g / 38) * Math.exp(-up / (6 + 10 * smooth(clamp01((h + 8) / 16))))
    + (1 - low * 0.6) * (0.45 * Math.exp(-g / 9) + 0.35 * Math.exp(-g / 2.2)) * clamp01((h + 2) / 6));
  c = mix(c, pal.glow, clamp01(glow));
  // Belt of Venus: a pink band opposite the sun just after sunset, the earth's shadow under it.
  const belt = clamp01(1 - Math.abs(h + 2.5) / 3.5) * smooth(clamp01((g - 100) / 60));
  if (belt > 0) {
    const band = Math.exp(-(((el - 9) / 6) ** 2)), shadow = Math.exp(-(((el - 1.5) / 3) ** 2));
    c = mix(c, [0.78, 0.56, 0.6], belt * band * 0.28);
    c = mix(c, [0.32, 0.34, 0.48], belt * shadow * 0.25);
  }
  // Moonlight: a soft halo, and a little more light in the whole sky, only once it is dark.
  if (moon && moon.alt > -1) {
    const dark = clamp01((-h - 6) / 8), k = dark * moon.lit ** 1.5 * clamp01((moon.alt + 1) / 6);
    if (k > 0) {
      const m = apart(az, el, moon.az, moon.alt) / RAD;
      const add = k * (0.2 * Math.exp(-m / 7) + 0.07 * Math.exp(-m / 35) + 0.03);
      c = mix(c, [0.62, 0.7, 0.84], clamp01(add));
    }
  }
  // Below the horizon: haze darkening into the ground (only seen past a flat horizon).
  if (el < 0) c = mix(c, pal.haze, clamp01(-el / 4));
  out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
  return out;
}

// The sky as a texture for the renderer: W azimuths (0..360) by H elevations from -12° to 90°,
// denser near the horizon (el = -12 + 102 v^1.7). RGBA bytes, row 0 at the bottom.
export const TEX = { W: 256, H: 128, lo: -12, span: 102, pow: 1.7 };
export function skyTexture(sky, out = new Uint8Array(TEX.W * TEX.H * 4)) {
  const s = prepare(sky), c = [0, 0, 0];
  for (let j = 0; j < TEX.H; j++) {
    const el = TEX.lo + TEX.span * (j / (TEX.H - 1)) ** TEX.pow;
    for (let i = 0; i < TEX.W; i++) {
      skyColor(s, (i / TEX.W) * 360, el, c);
      const o = (j * TEX.W + i) * 4;
      out[o] = c[0] * 255 + 0.5; out[o + 1] = c[1] * 255 + 0.5; out[o + 2] = c[2] * 255 + 0.5; out[o + 3] = 255;
    }
  }
  return out;
}

// CSS colour from 0..1 sRGB, with optional alpha.
export const css = (c, a = 1) => `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)} / ${a})`;
export { mix };
