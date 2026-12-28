import { TurboModuleRegistry } from 'react-native';
import type { ComponentType } from 'react';
import type { CanvasProps } from './Canvas';

// MapLibre is native code, so an app without it (Expo Go) shows the plain map. Merely importing the
// package would throw there: it is only required once its module is known to be present.
export const StreetMap: ComponentType<CanvasProps> | null = TurboModuleRegistry.get('MLRNMapViewModule') ? require('./StreetMap').StreetMap : null;
