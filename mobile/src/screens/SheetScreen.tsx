import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { useTheme } from '../ui/theme';

// A native iOS sheet as tall as what is in it. The browser build has none and draws one.
export const sheetOptions: NativeStackNavigationOptions = Platform.OS === 'web' ? { presentation: 'transparentModal', headerShown: false }
  : { presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true, sheetCornerRadius: 26, headerShown: false };
export function SheetScreen({ children }: { children: ReactNode }) {
  const c = useTheme(), inset = useSafeAreaInsets(), web = Platform.OS === 'web';
  const body = <View style={{ backgroundColor: c.sheet, paddingHorizontal: 20, paddingTop: 20, paddingBottom: Math.max(20, inset.bottom), ...(web && { borderTopLeftRadius: 26, borderTopRightRadius: 26 }) }}>{children}</View>;
  return web ? <View style={{ flex: 1, justifyContent: 'flex-end' }}>{body}</View> : body;
}
