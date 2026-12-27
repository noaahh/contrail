import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { useSession } from '../state/session';
import { settings } from '../state/settings';
import { Btn, T } from '../ui/kit';
import { SheetScreen } from './SheetScreen';

// Asked once, before the phone first turns the sky. True north comes with the location permission.
export function Point() {
  const nav = useNavigation(), { location } = useSession(), [busy, setBusy] = useState(false);
  async function compass() {
    setBusy(true);
    if (location.get().access.status === 'unknown') await location.allow();
    settings.set({ follow: true });
    nav.goBack();
  }
  return (
    <SheetScreen>
      <T t="heading" accessibilityRole="header" style={{ marginTop: 8 }}>Point your phone</T>
      <T soft style={{ marginTop: 12, marginBottom: 20 }}>Hold your phone upright, with the screen facing you. Contrail uses motion and compass readings to guide you. Taps get closer together as you turn toward the plane.</T>
      <Btn primary title="Use compass" busy={busy} onPress={compass} />
      <Btn title="Use directions only" onPress={() => { settings.set({ follow: false }); nav.goBack(); }} style={{ marginTop: 8 }} />
    </SheetScreen>
  );
}
