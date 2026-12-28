import { createContext, useContext } from 'react';
import { AMBER, PALETTES } from '@core/theme.js';
import type { Phase } from '../engine/heavens';

// The hour's colours, from the same table as the web app (core/theme.js).
export type Theme = { phase: Phase; glass: string; panel: string; sheet: string; ink: string; soft: string; page: string; line: string; fill: string };
const rgba = ([r, g, b, a]: number[]) => `rgba(${r}, ${g}, ${b}, ${a})`;
const fade = (hex: string, a: number) => rgba([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(a));
const make = (phase: Phase): Theme => {
  const p = (PALETTES as any)[phase];
  return { phase, glass: rgba(p.card), panel: rgba(p.panel), sheet: rgba(p.sheet), ink: p.ink, soft: p.soft, page: p.page, line: fade(p.ink, 0.16), fill: fade(p.ink, 0.09) };
};
export const THEMES: Record<Phase, Theme> = { day: make('day'), golden: make('golden'), dusk: make('dusk'), night: make('night') };
export { AMBER };
export const ON_AMBER = '#1B2233';
export const ThemeContext = createContext<Theme>(THEMES.night);
export const useTheme = () => useContext(ThemeContext);
