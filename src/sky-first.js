// Whether this browser gets the sky: a phone does, held upright or on its side, since it is taken
// outside. A desk has the map, with the horizon under it.
const phone = globalThis.matchMedia?.('(max-width: 767px), (pointer: coarse) and (max-height: 500px)');

export const skyFirst = () => !!phone?.matches;
// fn is called when that changes: a window made narrow, or wide again. Returns stop().
export function onSkyFirst(fn) {
  phone?.addEventListener('change', fn);
  return () => phone?.removeEventListener('change', fn);
}
