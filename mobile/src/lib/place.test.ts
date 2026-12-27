import { expect, test } from 'bun:test';
import { choosePlace } from './place';

const home = { lat: 46.5, lon: 7.5 };
const north = (m: number, accuracy = 10) => ({ lat: 46.5 + m / 111195, lon: 7.5, accuracy });

test('home until you are clearly away, and home again once you are back', () => {
  expect(choosePlace(null, home, null, 0)).toBeNull();
  expect(choosePlace(north(40), home, null, 0)).toBeNull();
  expect(choosePlace(north(250), home, null, 0)).toBeNull();
  expect(choosePlace(north(350, 100), home, null, 0)).toBeNull(); // may still be at home
  const out = choosePlace(north(350), home, null, 0)!;
  expect(out.kind).toBe('device');
  expect(choosePlace(north(250), home, out, 0)).not.toBeNull(); // the edge does not flicker
  expect(choosePlace(north(100), home, out, 0)).toBeNull();
});

test('a walk moves the place in steps, an unsure fix never does', () => {
  const a = choosePlace(north(2000), home, null, 0)!;
  expect(choosePlace(north(2050), home, a, 0)).toBe(a);
  expect(choosePlace(north(2150), home, a, 0)).not.toBe(a);
  expect(choosePlace(north(9000, 900), home, a, 0)).toBe(a);
  expect(choosePlace(north(0, 900), home, a, 0)).toBe(a);
  expect(choosePlace({ ...north(9000), accuracy: NaN }, home, a, 0)).toBe(a);
});
