import type { SharedValue } from 'react-native-reanimated';
import { phoneAxes, type Vec3 } from '../sky/camera';
import { trust, type Trust } from './guidance';
import type { Pose } from './usePose';

// One reading of the phone for Find and Identify: which way its back points, and whether the
// compass behind that can be believed.
export function attitudeOf(pose: Pose, t: SharedValue<Trust>, now: number, dt: number): { axes: { f: Vec3; r: Vec3; u: Vec3 } | null; pitch: number; heading: number; ok: boolean } {
  'worklet';
  const q = pose.q.value, axes = q ? phoneAxes(q) : null, R = 180 / Math.PI;
  const pitch = axes ? Math.asin(Math.max(-1, Math.min(1, axes.f[2]))) * R : -90, heading = axes ? Math.atan2(axes.f[0], axes.f[1]) * R : 0;
  const ok = trust(t.value, { now, poseAt: pose.at.value, north: !!q, accuracy: pose.accuracy.value, heading, level: pitch, rate: pose.rate.value, dt });
  return { axes, pitch, heading, ok };
}
