import type { SharedValue } from 'react-native-reanimated';
import { phoneAxes, type Vec3 } from '../sky/camera';
import { trust, type Trust } from './guidance';
import type { Pose } from './usePose';

// One reading of the phone: which way its back points, and whether the
// compass behind that can be believed.
export function attitudeOf(pose: Pose, t: SharedValue<Trust>, now: number, dt: number, most?: number): { axes: { f: Vec3; r: Vec3; u: Vec3 } | null; pitch: number; heading: number; ok: boolean } {
  'worklet';
  const q = pose.q.value, axes = q ? phoneAxes(q) : null, R = 180 / Math.PI;
  const pitch = axes ? Math.asin(Math.max(-1, Math.min(1, axes.f[2]))) * R : -90, heading = axes ? Math.atan2(axes.f[0], axes.f[1]) * R : 0;
  const ok = trust(t.value, { now, poseAt: pose.at.value, north: !!q, accuracy: pose.accuracy.value, heading, level: pitch, rate: pose.rate.value, dt }, most);
  return { axes, pitch, heading, ok };
}

// Level axes for the phone's heading and forward vector, whatever way the phone is rolled.
export function levelAxes(f: Vec3, heading: number): { f: Vec3; r: Vec3; u: Vec3 } {
  'worklet';
  const h = (heading * Math.PI) / 180, r: Vec3 = [Math.cos(h), -Math.sin(h), 0];
  return { f, r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] };
}
