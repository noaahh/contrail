import type { Phase } from '../engine/heavens';

// The measures and colours of the sky illustration in Flight data (screens/SkyPlot.tsx), for 353 pt
// of width. The colours are the hour's, dark enough for white text wherever some stands on them.
export const HORIZON = 188, FOOT = 224 - HORIZON, EYE_X = 34, RAY = 104, ARC = 63, RING = 17;
export const SKIES: Record<Phase, [string, string, string]> = { // top, at MID, bottom
  day: ['#153559', '#2c6391', '#4d80a2'], golden: ['#241f36', '#6a4550', '#b0745a'], dusk: ['#111d36', '#3e4e74', '#96696a'], night: ['#0b1222', '#1b2743', '#3c4668'],
};
export const MID = 0.65, FAR = ['#192c46', 0.46] as const, NEAR = ['#10192c', 0.79] as const;

// Where the angle's number goes, from the eye, and up from the horizon to its lower edge: beside
// the arc, or above it while the ring is that low. k: the size of the drawing.
export const angleAt = (elevation: number, k: number) => (elevation < 25 ? { x: 22 * k, up: 38 * k } : { x: (ARC + 4) * k, up: 2 });
