// A bearing is useful near the skyline. Close to the zenith a tiny movement can flip it.
export function landmarkCue(points, bearing, elevation) {
  if (!Array.isArray(points) || !Number.isFinite(bearing) || !(elevation > 0 && elevation < 65)) return null;
  let best = 21, cue = null;
  for (const p of points) {
    if (!p?.name || !Number.isFinite(p.bearing)) continue;
    const offset = (bearing - p.bearing + 540) % 360 - 180;
    if (Math.abs(offset) >= best) continue;
    best = Math.abs(offset);
    cue = best <= 4 ? `In line with ${p.name}` : `${offset < 0 ? 'Left' : 'Right'} of ${p.name}`;
  }
  return cue;
}
