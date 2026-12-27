import { Camera, GeoJSONSource, Images, Layer, Map as Streets, type CameraRef } from '@maplibre/maplibre-react-native';
import { useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet } from 'react-native';
import type { CanvasProps } from './Canvas';
import { featuresOf, layersFor, SOURCES, unchanged } from './layers';
import { inward, outward, ZOOM_MAX, ZOOM_MIN } from './mercator';

// The map with streets: MapLibre has the gestures and the camera, the overlay is part of its style.
// Only loaded when MapLibre is in this app (streets.ts).
const ICONS = { 'plane-amber': require('../../assets/plane-amber.png'), 'plane-light': require('../../assets/plane-light.png'), 'plane-dark': require('../../assets/plane-dark.png') };

export function StreetMap({ ref, url, basemap, ground, start, frame, overlay, still, quiet, onView, onTap, onStreets }: CanvasProps) {
  const camera = useRef<CameraRef>(null), f = useRef(frame), had = useRef<ReturnType<typeof featuresOf> | null>(null), data = useMemo(() => (had.current = unchanged(had.current, featuresOf(overlay))), [overlay]), layers = useMemo(() => layersFor(basemap.fonts), [basemap]);
  f.current = frame;
  const first = useRef(outward(start, frame)).current;
  useImperativeHandle(ref, () => ({
    fly(to) {
      const { lat, lon, zoom } = outward(to, f.current);
      if (still) camera.current?.jumpTo({ center: [lon, lat], zoom }); else camera.current?.easeTo({ center: [lon, lat], zoom, duration: 350, easing: 'ease' });
    },
  }), [still]);
  const moved = (e: { nativeEvent: { center: readonly number[]; zoom: number; userInteraction: boolean } }) => {
    const { center, zoom, userInteraction } = e.nativeEvent;
    onView(inward({ lat: center[1], lon: center[0], zoom }, f.current), userInteraction);
  };
  return (
    <Streets style={[StyleSheet.absoluteFill, { backgroundColor: ground }]} mapStyle={url!} dragPan={!quiet} touchZoom={!quiet} doubleTapZoom={!quiet} doubleTapHoldZoom={!quiet} touchRotate={false} touchPitch={false}
      attribution={false} logo={false} compass={false} scaleBar={false} accessibilityElementsHidden
      onRegionIsChanging={moved} onRegionDidChange={moved} onPress={(e) => onTap(e.nativeEvent.point[0], e.nativeEvent.point[1])}
      onDidFinishLoadingStyle={() => onStreets('ready')} onDidFailLoadingMap={() => onStreets('failed')}>
      <Camera ref={camera} initialViewState={{ center: [first.lon, first.lat], zoom: first.zoom }} minZoom={ZOOM_MIN} maxZoom={ZOOM_MAX} />
      <Images images={ICONS} />
      {SOURCES.map((id) => (
        <GeoJSONSource key={id} id={`contrail-${id}`} data={data[id]}>
          {layers.filter((l) => l.source === id).map(({ source: _, ...l }) => <Layer key={l.id} {...(l as any)} id={`contrail-${l.id}`} />)}
        </GeoJSONSource>
      ))}
    </Streets>
  );
}
