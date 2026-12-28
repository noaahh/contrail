import { expect, test } from 'bun:test';
import CanvasKitInit from 'canvaskit-wasm/bin/full/canvaskit';
import { flatHorizon } from '@core/horizon.js';
import { ROWS, skyline, type Horizon } from '../engine/horizon';
import { codeOf, HILLS, SKY } from './shader';

const load = () => (CanvasKitInit as any)({ locateFile: (f: string) => require.resolve(`canvaskit-wasm/bin/full/${f}`) });

// The same compiler as on the phone (Skia's), so a typo in the SkSL shows here.
test('the shaders compile', async () => {
  const ck = await load();
  for (const [name, src] of [['sky', SKY], ['hills', HILLS]]) {
    let error = '';
    ck.RuntimeEffect.Make(src, (e: string) => { error = `${name}: ${e}`; });
    expect(error).toBe('');
  }
});

// Skia takes the values by position: this is the order in which paint.ts hands them over.
test('the uniforms are in the order paint.ts fills them', async () => {
  const ck = await load(), names = (src: string) => { const e = ck.RuntimeEffect.Make(src); return Array.from({ length: e.getUniformCount() }, (_, i) => e.getUniformName(i)); };
  const head = ['uCenter', 'uScale', 'uK', 'uF', 'uR', 'uU'];
  expect(names(SKY)).toEqual([...head, 'uSun', 'uSunColor', 'uSunR', 'uSunOn', 'uMoon', 'uMoonR', 'uLit', 'uDark']);
  expect(names(HILLS)).toEqual([...head, 'uBlend', 'uNight', 'uDim', 'uCols', 'uGround']);
});

// The skyline goes through Skia as on the phone: an sRGB picture read by a shader that draws on a
// surface of another colour space, where Skia converts what the shader reads.
test('angles survive a Display P3 canvas', async () => {
  const ck = await load(), h = flatHorizon(1.7) as Horizon, n = h.bands[0].angle.length;
  h.flat = false;
  h.bands.forEach((b, k) => { b.angle = Float32Array.from({ length: n }, (_, i) => -20 + ((i * 37 + k * 11) % 1000) * 0.0613); });
  const s = skyline(h, []), info = (cs: any, width: number, height: number) => ({ width, height, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Opaque, colorSpace: cs });
  const image = ck.MakeImage(info(ck.ColorSpace.SRGB, s.width, s.height), s.bytes, s.width * 4);
  const effect = ck.RuntimeEffect.Make(`uniform shader uNow; uniform float uCols; ${codeOf('uNow')}
    half4 main(float2 p) { float v = floor((code_uNow(floor(p.x), floor(p.y)) + 90.0) / 180.0 * 65535.0 + 0.5); return half4(half(floor(v / 256.0) / 255.0), half(mod(v, 256.0) / 255.0), 0.0, 1.0); }`);
  for (const space of ['SRGB', 'DISPLAY_P3']) {
    const mem = ck.Malloc(Uint8Array, n * ROWS * 4), surface = ck.MakeRasterDirectSurface(info(ck.ColorSpace[space], n, ROWS), mem, n * 4), paint = new ck.Paint();
    paint.setShader(effect.makeShaderWithChildren([n], [image.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Nearest, ck.MipmapMode.None)]));
    surface.getCanvas().drawPaint(paint); surface.flush();
    const out = mem.toTypedArray();
    let worst = 0;
    h.bands.forEach((b, k) => b.angle.forEach((deg, i) => { const o = (k * n + i) * 4; worst = Math.max(worst, Math.abs(((out[o] * 256 + out[o + 1]) / 65535) * 180 - 90 - deg)); }));
    expect([space, worst < 0.004]).toEqual([space, true]);
  }
});
