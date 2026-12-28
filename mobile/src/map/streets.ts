import { TurboModuleRegistry } from 'react-native';
import type { ComponentType } from 'react';
import type { CanvasProps } from './Canvas';

// MapLibre is native code, so an app without it (Expo Go) shows the streets in a web view, and one
// without either the plain map. Merely importing either package would throw where it is missing: it
// is only required once its module is known to be present.
const has = (name: string) => TurboModuleRegistry.get(name) != null;
export const StreetMap: ComponentType<CanvasProps> | null = has('MLRNMapViewModule') ? require('./StreetMap').StreetMap : has('RNCWebViewModule') ? require('./WebStreetMap').StreetMap : null;
