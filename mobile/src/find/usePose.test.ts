import { expect, mock, test } from 'bun:test';

// As on the phone: what the JS thread writes to a shared value is not there yet when it reads it
// back, and a sensor that ran before still has its last reading. Derived values run there first.
const stale = { qx: 0, qy: 0, qz: 0.6, qw: 0.8 };
let first: unknown[] = [];
const late = (v: unknown) => ({ get value() { return v; }, set value(_) {} });
mock.module('react', () => ({ useEffect() {}, useState: (v: unknown) => [v, () => {}] }));
mock.module('expo-location', () => ({}));
mock.module('react-native-reanimated', () => ({
  IOSReferenceFrame: {}, SensorType: { ROTATION: 1, GYROSCOPE: 2 }, useSharedValue: late,
  useAnimatedSensor: (type: number) => ({ sensor: { value: type === 1 ? stale : { x: 0, y: 0, z: 0 } }, isAvailable: true }),
  useDerivedValue: (f: () => unknown) => { const v = f(); first.push(v); return { value: v }; },
}));

test('the sensors start a second time, with the last reading still there', async () => {
  const { usePose } = await import('./usePose');
  first = [];
  usePose(0);
  expect(first).toEqual([null, 0]); // the old reading is not taken for a new one
});
