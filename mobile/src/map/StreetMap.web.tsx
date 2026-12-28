import { useEffect, useImperativeHandle, useRef } from 'react';
import { Image } from 'react-native';
import type { CanvasProps } from './Canvas';
import { featuresOf, layersFor, SOURCES, unchanged } from './layers';
import { inward, outward } from './mercator';

// For the screenshots: the same layers on MapLibre's own browser library, which test/serve.ts serves
// from the web app's packages. Nothing of the phone's map is in here but layers.ts.
const ICONS = { 'plane-amber': require('../../assets/plane-amber.png'), 'plane-light': require('../../assets/plane-light.png'), 'plane-dark': require('../../assets/plane-dark.png') };
const script = () => new Promise<any>((done, no) => { const w = globalThis as any; if (w.maplibregl) return done(w.maplibregl); const s = document.createElement('script'); s.src = '/maplibre-gl.js'; s.onload = () => done(w.maplibregl); s.onerror = no; document.head.append(s); });

export function StreetMap({ ref, url, basemap, ground, start, frame, overlay, onView, onTap, onStreets }: CanvasProps) {
  const box = useRef<HTMLDivElement>(null), map = useRef<any>(null), now = useRef({ frame, overlay, onView, onTap });
  now.current = { frame, overlay, onView, onTap };
  const had = useRef<ReturnType<typeof featuresOf> | null>(null);
  const put = () => { const m = map.current, was = had.current; if (!m?.getSource('words')) return; const f = (had.current = unchanged(was, featuresOf(now.current.overlay))); for (const s of SOURCES) if (f[s] !== was?.[s]) m.getSource(s).setData(f[s]); };
  useImperativeHandle(ref, () => ({ fly(to) { const v = outward(to, now.current.frame); map.current?.jumpTo({ center: [v.lon, v.lat], zoom: v.zoom }); } }), []);
  useEffect(() => {
    let on = true;
    script().then(async (gl) => {
      if (!on) return;
      const v = outward(start, frame), m = (map.current = new gl.Map({ container: box.current, style: url, center: [v.lon, v.lat], zoom: v.zoom, attributionControl: false, dragRotate: false, fadeDuration: 0 }));
      const said = (e: any) => { const c = m.getCenter(); now.current.onView(inward({ lat: c.lat, lon: c.lng, zoom: m.getZoom() }, now.current.frame), !!e.originalEvent); };
      m.on('move', said); m.on('click', (e: any) => now.current.onTap(e.point.x, e.point.y));
      m.on('error', (e: any) => { if (!e.tile && !m.isStyleLoaded()) onStreets('failed'); });
      m.on('load', async () => {
        for (const [k, a] of Object.entries(ICONS)) m.addImage(k, (await m.loadImage((Image as any).resolveAssetSource?.(a)?.uri ?? (a as any).uri ?? a)).data, { pixelRatio: 3 });
        const f = featuresOf(now.current.overlay);
        for (const s of SOURCES) m.addSource(s, { type: 'geojson', data: f[s] });
        for (const l of layersFor(basemap.fonts)) m.addLayer(l);
        onStreets('ready');
      });
    }, () => onStreets('failed'));
    return () => { on = false; map.current?.remove(); map.current = null; };
  }, [url]);
  useEffect(put, [overlay]);
  return <div ref={box} style={{ position: 'absolute', inset: 0, backgroundColor: ground }} />;
}
