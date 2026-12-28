import type { ComponentType } from 'react';
import type { CanvasProps } from './Canvas';

// The browser build is only for screenshots: they say whether they want streets.
export const StreetMap: ComponentType<CanvasProps> | null = (globalThis as any).__streets ? require('./StreetMap').StreetMap : null;
