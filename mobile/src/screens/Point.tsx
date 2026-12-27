import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { useLocation, useSession } from '../state/session';
import { Btn, T } from '../ui/kit';
import { SheetScreen } from './SheetScreen';

// True north comes with the location permission. Opened only by a button, for whoever was not asked yet.
export function Point() {
  const nav = useNavigation(), { location } = useSession(), { where } = useLocation(), [busy, setBusy] = useState(false);
  async function allow() { setBusy(true); await location.allow(); nav.goBack(); }
  return (
    <SheetScreen>
      <T t="heading" accessibilityRole="header" style={{ marginTop: 8 }}>Follow your phone?</T>
      <T soft style={{ marginTop: 12, marginBottom: 20 }}>Contrail needs location access to find true north.{where.place.kind === 'home' ? ' Your view stays at home.' : ''}</T>
      <Btn primary title="Allow location" busy={busy} onPress={allow} />
      <Btn title="Keep browsing" onPress={() => nav.goBack()} style={{ marginTop: 8 }} />
    </SheetScreen>
  );
}
