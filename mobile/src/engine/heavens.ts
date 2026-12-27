import { apply, limitingMagnitude, moonPosition, refract, starMatrix } from '@core/astro.js';
import { azOf, dirOf, elOf } from '@core/projection.js';
import { mix, prepare, skyTexture } from '@core/sky-color.js';
import { sunPosition } from '@core/sun.js';
import { phaseOf } from '@core/theme.js';

// The sky itself for one place and minute: colours, sun, moon and the stars you can see, ready to
// draw. A few tens of milliseconds of work, done off the UI thread once a minute.
export type Phase = 'day' | 'golden' | 'dusk' | 'night';
export type Catalogue = { n: number; xyz: Float32Array; mag: Float32Array; bv: Float32Array };
export type Heavens = {
  at: number; sunAlt: number; phase: Phase;
  texture: Uint8Array;             // core/sky-color.js skyTexture
  sun: number[]; sunColor: number[]; sunOn: number;
  moon: number[]; moonRadius: number; lit: number; dark: number; // radius in radians, dark 0 by day to 1 at night
  ground: number[]; trail: number[]; // colours, 0 to 1: the near hills, contrails
  cells: { dir: number[]; stars: Float32Array }[]; // by part of the sky; per star: east, north, up, bucket
};
// Stars are drawn a bucket at a time: size by colour by brightness.
export const SIZES = [1.1, 1.5, 2, 2.7], TINTS = [[0.8, 0.87, 1], [1, 0.98, 0.95], [1, 0.84, 0.66]], ALPHAS = [0.25, 0.5, 0.75, 1];
export const CELL = 15; // degrees

export function heavens(t: number, lat: number, lon: number, cat: Catalogue | null): Heavens {
  'worklet';
  const s = sunPosition(t, lat, lon), m = moonPosition(t, lat, lon);
  const sky = prepare({ sun: { alt: s.altitude, az: s.azimuth }, moon: { alt: m.altitude, az: m.azimuth, lit: m.lit } } as any) as any;
  const phase = phaseOf(s.altitude) as Phase, clamp = (v: number) => { 'worklet'; return Math.min(1, Math.max(0, v)); };
  const cells = new Map<number, number[]>(), lim = limitingMagnitude(s.altitude);
  if (cat && lim > 0) {
    const turn = starMatrix(t, lat, lon), v = [0, 0, 0];
    for (let i = 0; i < cat.n; i++) {
      const mag = cat.mag[i];
      if (mag > lim + 0.4) continue;
      apply(turn, [cat.xyz[i * 3], cat.xyz[i * 3 + 1], cat.xyz[i * 3 + 2]], v);
      if (v[2] < -0.02) continue;
      const az = azOf(v[0], v[1]), el = refract(elOf(v[0], v[1], v[2])) as number;
      // Fading at the edge of what the eye can see, and in the haze low down.
      const a = clamp((lim + 0.4 - mag) / 1.8) * (0.42 + 0.58 * clamp((4.2 - mag) / 5)) * clamp((el + 0.5) / 7.5);
      if (a < 0.06) continue;
      const size = mag < 0.5 ? 3 : mag < 2 ? 2 : mag < 3.6 ? 1 : 0, tint = cat.bv[i] < 0.2 ? 0 : cat.bv[i] < 0.9 ? 1 : 2;
      const bucket = (size * TINTS.length + tint) * ALPHAS.length + Math.min(3, Math.floor(a * 4));
      const d = dirOf(az, el) as number[], key = Math.floor(az / CELL) * 100 + Math.floor(Math.max(0, el) / CELL);
      let list = cells.get(key);
      if (!list) cells.set(key, (list = []));
      list.push(d[0], d[1], d[2], bucket);
    }
  }
  const warm = phase === 'golden' ? 0.5 : phase === 'dusk' ? 0.3 : 0;
  return {
    at: t, sunAlt: s.altitude, phase,
    texture: skyTexture(sky) as Uint8Array,
    sun: dirOf(s.azimuth, refract(s.altitude)) as number[],
    sunColor: mix([1, 0.62, 0.36], [1, 0.97, 0.9], clamp((s.altitude + 1) / 12)) as number[],
    sunOn: refract(s.altitude) > -1.7 ? 1 : 0,
    moon: dirOf(m.azimuth, refract(m.altitude)) as number[], moonRadius: (m.radius * Math.PI) / 180, lit: m.lit, dark: clamp((-s.altitude - 1) / 9),
    ground: sky.pal.ground, trail: mix([1, 1, 1], sky.pal.glow, warm) as number[],
    cells: [...cells].map(([key, list]) => ({
      dir: dirOf((Math.floor(key / 100) + 0.5) * CELL, ((key % 100) + 0.5) * CELL) as number[], stars: Float32Array.from(list),
    })),
  };
}
