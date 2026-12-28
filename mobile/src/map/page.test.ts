import { expect, test } from 'bun:test';
import { featuresOf, layersFor } from './layers';
import { page, tell } from './page';

test('a name from the feed cannot end the page’s script, and still arrives whole', () => {
  const text = 'A</script><script>x', data = featuresOf({ areas: [], lines: [], dots: [], planes: [], words: [{ lat: 1, lon: 2, text, dy: 0, color: [1, 1, 1, 1], pill: false }] });
  const html = page({ url: 'https://x.example/style', ground: '#000', center: [2, 1], zoom: 9, min: 3, max: 16, quiet: false, icons: {}, layers: layersFor(['A']), data });
  expect(html.match(/<\/script>/g)!.length).toBe(3);
  expect(html.match(/<script/g)!.length).toBe(3);
  let got: any;
  new Function('window', 'contrail', tell('data', data))({ contrail: true }, { data: (d: any) => { got = d; } });
  expect(got.words.features[0].properties.text).toBe(text);
});
