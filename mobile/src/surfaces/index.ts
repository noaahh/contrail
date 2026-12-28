import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

// The Live Activity and the widgets, where this build has them: not in Expo Go, and not in a build
// made with CONTRAIL_EXTENSIONS=0. null everywhere else, and then nothing in the app mentions them.
let loaded: typeof import('./layouts') | null | undefined;
export function layouts() {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (Platform.OS !== 'ios' || Constants.expoConfig?.extra?.extensions === false || !requireOptionalNativeModule('ExpoWidgets') || !requireOptionalNativeModule('ExpoUI')) return loaded;
  try { loaded = require('./layouts') as typeof import('./layouts'); } catch (e) { console.warn('widgets', e); }
  return loaded;
}
