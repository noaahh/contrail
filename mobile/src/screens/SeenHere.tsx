import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { phaseOf } from '@core/theme.js';
import { useEngine, useSession } from '../state/session';
import type { Phase } from '../engine/heavens';
import { MapLayer } from '../map/MapLayer';
import { zoomFor } from '../map/mercator';
import { seenOverlay } from '../map/overlay';
import { Btn } from '../ui/kit';
import type { Routes } from './Sky';

// Where a plane was seen from, out of the Logbook, which stays open below. Only the map and its
// tiles: nothing is watched here, and where you stand does not change.
export function SeenHere() {
  const nav = useNavigation(), { params: at } = useRoute<RouteProp<Routes, 'SeenHere'>>(), { config } = useSession(), { sunAlt } = useEngine(), inset = useSafeAreaInsets(), size = useWindowDimensions();
  const [bar, setBar] = useState(52 + 24 + inset.bottom), phase = phaseOf(sunAlt) as Phase, overlay = useMemo(() => seenOverlay(at, at.when), [at]);
  return (
    <View style={{ flex: 1 }}>
      <MapLayer style={config.map} dark={phase === 'dusk' || phase === 'night'} phase={phase} frame={{ width: size.width, height: size.height, top: inset.top, bottom: bar }}
        start={{ lat: at.lat, lon: at.lon, zoom: zoomFor(700, size.width / 2, at.lat) }} overlay={overlay} onView={() => {}} onTap={() => {}} />
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: 0, paddingBottom: inset.bottom + 12 }} onLayout={(e) => setBar(Math.round(e.nativeEvent.layout.height))}>
        <Btn icon="chevron.left" title="Back to Logbook" onPress={() => nav.goBack()} style={{ backgroundColor: '#0A0E18EB' }} textStyle={{ color: '#F3F5F9' }} />
      </View>
    </View>
  );
}
