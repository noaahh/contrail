import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';
import { useSession } from '../state/session';
import { settings } from '../state/settings';
import { Btn, T } from '../ui/kit';
import { SheetScreen } from './SheetScreen';
import type { Routes } from './Sky';

// Asked once, before the phone first turns the sky. True north comes with the location permission.
export function Point() {
  const nav = useNavigation<NativeStackNavigationProp<Routes>>(), naming = !!useRoute<RouteProp<Routes, 'Point'>>().params?.naming, { location } = useSession(), [busy, setBusy] = useState(false);
  async function compass() {
    setBusy(true);
    if (location.get().access.status === 'unknown') await location.allow();
    settings.set({ follow: true });
    nav.goBack();
  }
  return (
    <SheetScreen>
      <T t="heading" accessibilityRole="header" style={{ marginTop: 8 }}>Point your phone</T>
      <T soft style={{ marginTop: 12, marginBottom: 20 }}>Hold your phone upright, with the screen facing you. Contrail uses motion and compass readings to guide you. {naming ? 'Point at a plane to see likely matches.' : 'Taps get closer together as you turn toward the plane.'}</T>
      <Btn primary title="Use compass" busy={busy} onPress={compass} />
      {naming ? <Btn title="Use map" onPress={() => nav.popTo('Sky', { then: 'map' })} style={{ marginTop: 8 }} />
        : <Btn title="Use directions only" onPress={() => { settings.set({ follow: false }); nav.goBack(); }} style={{ marginTop: 8 }} />}
    </SheetScreen>
  );
}
