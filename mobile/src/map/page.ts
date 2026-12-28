import type { featuresOf, layersFor } from './layers';

// The street map as a web page, for an app without MapLibre in it that has a web view (Expo Go).
// The library is the web app's version, held to its hash; the page gets nothing but the map.
const LIB = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.1/dist/maplibre-gl', JS = 'sha384-nXMl9YiLoSG5KBPTFgvxVuIqQQcqIvo0bFrvoEaGJC6r7IibIzF1S36Zbf/sKBtL', CSS = 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK';

export type PageStart = { url: string; ground: string; center: [number, number]; zoom: number; min: number; max: number; quiet: boolean; icons: Record<string, string>; layers: ReturnType<typeof layersFor>; data: ReturnType<typeof featuresOf> };
export type Said = ['view', number, number, number, boolean] | ['tap', number, number] | ['ready'] | ['failed'];
const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
// What the app tells the page. It may come before the page is there: then the page starts with it.
export const tell = (what: 'data' | 'fly' | 'quiet', value: unknown) => `window.contrail && contrail.${what}(${json(value)}); true;`;

export const page = (s: PageStart) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="${LIB}.css" integrity="${CSS}" crossorigin="anonymous">
<style>html,body,#map{margin:0;height:100%;background:${s.ground};overflow:hidden;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent}</style>
</head><body><div id="map"></div>
<script>const say = (...m) => window.ReactNativeWebView.postMessage(JSON.stringify(m));</script>
<script src="${LIB}.js" integrity="${JS}" crossorigin="anonymous" onerror="say('failed')"></script>
<script>
const S = ${json(s)};
let ready = false, data = S.data;
const map = new maplibregl.Map({ container: 'map', style: S.url, center: S.center, zoom: S.zoom, minZoom: S.min, maxZoom: S.max, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 0 });
map.touchZoomRotate.disableRotation();
window.contrail = {
  data(d) { data = { ...data, ...d }; if (ready) for (const k in d) map.getSource('contrail-' + k).setData(d[k]); },
  fly(v) { v.ms ? map.easeTo({ center: v.center, zoom: v.zoom, duration: v.ms }) : map.jumpTo({ center: v.center, zoom: v.zoom }); },
  quiet(q) { for (const h of ['dragPan', 'touchZoomRotate', 'doubleClickZoom']) map[h][q ? 'disable' : 'enable'](); map.touchZoomRotate.disableRotation(); },
};
contrail.quiet(S.quiet);
map.on('move', (e) => { const c = map.getCenter(); say('view', c.lat, c.lng, map.getZoom(), !!e.originalEvent); });
map.on('click', (e) => say('tap', e.point.x, e.point.y));
map.on('error', (e) => { if (!ready && !e.tile) say('failed'); });
map.once('style.load', async () => {
  try {
    for (const k in S.icons) map.addImage(k, (await map.loadImage(S.icons[k])).data, { pixelRatio: 3 });
    for (const k in data) map.addSource('contrail-' + k, { type: 'geojson', data: data[k] });
    for (const l of S.layers) map.addLayer({ ...l, id: 'contrail-' + l.id, source: 'contrail-' + l.source });
    ready = true; say('ready');
  } catch { say('failed'); }
});
</script></body></html>`;
