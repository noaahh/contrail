import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { IOSReferenceFrame, SensorType, useAnimatedSensor, useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';
import type { Quat } from '../sky/camera';

// The phone's attitude from true north, for as long as something is pointed at. Core Motion fuses
// it (compass, gyro and tilt) and Reanimated hands it to the UI thread as it comes, also in Expo
// Go. How sure the compass is comes from expo-location; without either there are only words.
export type Pose = { q: SharedValue<Quat | null>; at: SharedValue<number>; rate: SharedValue<number>; accuracy: SharedValue<number | null>; available: boolean };
const WITHIN = [null, 50, 35, 20]; // degrees, by expo-location's level

export function usePose(correction: number): Pose {
  const rotation = useAnimatedSensor(SensorType.ROTATION, { iosReferenceFrame: IOSReferenceFrame.XTrueNorthZVertical, adjustToInterfaceOrientation: false, interval: 'auto' });
  const gyro = useAnimatedSensor(SensorType.GYROSCOPE, { adjustToInterfaceOrientation: false, interval: 'auto' });
  // Reanimated keeps one reading per sensor for good: what is there at first is from the last time.
  const old = useSharedValue<number[] | null>(null), [asked, setAsked] = useState(false);
  const at = useSharedValue(NaN), accuracy = useSharedValue<number | null>(null), half = (-correction * Math.PI) / 360;
  const q = useDerivedValue<Quat | null>(() => {
    const { qx, qy, qz, qw } = rotation.sensor.value;
    // Core Motion gives nothing but zeros when it has no true north to measure from. And no number
    // that is none may get further: smoothing would keep it, and the sky would stay black.
    if (!(qx * qx + qy * qy + qz * qz + qw * qw >= 0.5)) return null;
    // The JS thread runs this first, and there a value just written cannot be read back yet.
    const was = old.value;
    if (!was) { old.value = [qx, qy, qz, qw]; return null; }
    if (was[0] === qx && was[1] === qy && was[2] === qz && was[3] === qw) return null;
    at.value = Date.now();
    // Turned about the vertical by what was set in Settings; clockwise is negative there.
    const s = Math.sin(half), c = Math.cos(half);
    return { x: c * qx - s * qy, y: c * qy + s * qx, z: c * qz + s * qw, w: c * qw - s * qz };
  });
  const rate = useDerivedValue(() => { const { x, y, z } = gyro.sensor.value; return (Math.hypot(x, y, z) * 180) / Math.PI; });
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null, on = true;
    // trueHeading is -1 until iOS knows the declination: until then north is only magnetic.
    Location.watchHeadingAsync((h) => { accuracy.value = h.trueHeading >= 0 ? WITHIN[h.accuracy] ?? null : null; }, () => { accuracy.value = null; })
      .then((s) => { if (on) sub = s; else s.remove(); }).catch(() => { accuracy.value = null; });
    return () => { on = false; sub?.remove(); };
  }, []);
  useEffect(() => setAsked(true), []); // registered by now, or not
  return { q, at, rate, accuracy, available: !asked || rotation.isAvailable };
}
