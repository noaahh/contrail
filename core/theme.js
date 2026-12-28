// The overlay follows the light outside: day, golden hour, dusk and night, from the sun's altitude
// at home. Cards stay dark glass in every phase (the sky behind them can be anything from noon
// blue to black), tinted to the hour.

// Sun altitude (degrees) -> phase. Golden hour from 6° above to 4° below the horizon, dusk down
// to nautical twilight, night below.
export function phaseOf(sunAlt) {
  if (sunAlt >= 6) return 'day';
  if (sunAlt >= -4) return 'golden';
  if (sunAlt >= -12) return 'dusk';
  return 'night';
}

// card: the glass behind everything on the sky; panel: drawers; sheet: the phone's opaque sheet
// and full-screen panels. ink and soft: text; amber: the accent (and its text).
export const PALETTES = {
  night: { card: [10, 14, 24, 0.84], panel: [10, 14, 24, 0.95], sheet: [12, 16, 27, 1], ink: '#f3f5f9', soft: '#c3ccda', page: '#05070d' },
  dusk: { card: [22, 20, 44, 0.84], panel: [20, 18, 40, 0.95], sheet: [22, 20, 43, 1], ink: '#f5f3fb', soft: '#cdc9e2', page: '#14122a' },
  golden: { card: [38, 25, 22, 0.84], panel: [34, 22, 20, 0.95], sheet: [36, 24, 22, 1], ink: '#fbf6f1', soft: '#e6d5c6', page: '#2a1c1a' },
  day: { card: [16, 30, 52, 0.84], panel: [14, 28, 48, 0.95], sheet: [16, 30, 51, 1], ink: '#f5f8fc', soft: '#d3dcea', page: '#1c3150' },
};
// '#rrggbb' or [r, g, b] to [r, g, b], 0 to 255.
export const hex = (c) => (Array.isArray(c) ? c : [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
export const AMBER = '#ffc46b';
export const AMBER_RGB = hex(AMBER).map((v) => v / 255); // 0 to 1, for Skia
export const MAP_GROUND = { day: '#dfe3ea', golden: '#d9dbe0', dusk: '#1d2433', night: '#141a26' };

const rgba = ([r, g, b, a]) => `rgb(${r} ${g} ${b} / ${a})`;
// CSS custom properties for a phase (index.css has the night ones for the first paint).
export function themeVars(phase) {
  const p = PALETTES[phase];
  return { '--card': rgba(p.card), '--panel': rgba(p.panel), '--sheet': rgba(p.sheet), '--ink': p.ink, '--soft': p.soft, '--page': p.page };
}

// WCAG contrast. Colours: '#rrggbb' or [r, g, b].
const lum = (c) => {
  const [r, g, b] = hex(c).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
// A translucent [r, g, b, a] over an opaque background.
export const over = ([r, g, b, a], bg) => hex(bg).map((v, i) => Math.round([r, g, b][i] * a + v * (1 - a)));
