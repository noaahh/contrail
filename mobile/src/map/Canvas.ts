import type { Ref } from 'react';
import type { Basemap } from './basemap';
import type { Frame, MapView } from './mercator';
import type { Overlay } from './overlay';

// What both maps can do: StreetMap (MapLibre) and PlainMap (Skia). The middle of a view is the
// middle of what the frame leaves free, for both.
export type Streets = 'loading' | 'ready' | 'failed';
export type MapHandle = { fly(to: MapView): void };
export type CanvasProps = {
  ref?: Ref<MapHandle>;
  url: string | null; basemap: Basemap; ground: string; // the style, what it says, the colour below it
  start: MapView; frame: Frame; overlay: Overlay; still: boolean; quiet: boolean; // quiet: no gestures
  onView: (v: MapView, byHand: boolean) => void;
  onTap: (x: number, y: number) => void;
  onStreets: (s: Streets) => void;
};
