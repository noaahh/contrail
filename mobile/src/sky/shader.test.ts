import { expect, test } from 'bun:test';
import CanvasKitInit from 'canvaskit-wasm/bin/full/canvaskit';
import { HILLS, SKY } from './shader';

// The same compiler as on the phone (Skia's), so a typo in the SkSL shows here.
test('the shaders compile', async () => {
  const ck = await (CanvasKitInit as any)({ locateFile: (f: string) => require.resolve(`canvaskit-wasm/bin/full/${f}`) });
  for (const [name, src] of [['sky', SKY], ['hills', HILLS]]) {
    let error = '';
    ck.RuntimeEffect.Make(src, (e: string) => { error = `${name}: ${e}`; });
    expect(error).toBe('');
  }
});
