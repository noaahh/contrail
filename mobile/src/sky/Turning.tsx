import { useEffect } from 'react';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { attitudeOf } from '../find/attitude';
import { newTrust } from '../find/guidance';
import { usePose } from '../find/usePose';
import { newMotion, newWatch, report, turn, TUNE, type Compass, type Motion } from './motion';
import type { Sky } from './useSky';

// The phone turns the sky for as long as this is mounted, and only then do the sensors run.
export function Turning({ sky, correction, still, lowPower, onCompass, onAbsent }: { sky: Sky; correction: number; still: boolean; lowPower: boolean; onCompass: (c: Compass) => void; onAbsent: () => void }) {
  const pose = usePose(correction), t = useSharedValue(newTrust()), m = useSharedValue<Motion | null>(null), w = useSharedValue(newWatch()), said = useSharedValue<Compass>('waiting'), shown = useSharedValue(0);
  useFrameCallback((f) => {
    'worklet';
    if (!sky.steer.value) return; // a finger took over; React follows
    const now = Date.now(), dt = Math.min(100, f.timeSincePreviousFrame ?? 16), { pitch, heading, ok } = attitudeOf(pose, t, now, dt, TUNE.COMPASS_DEG);
    const c = report(w.value, now, ok, pose.at.value);
    if (c !== said.value) { said.value = c; scheduleOnRN(onCompass, c); }
    // A finger rests on the sky: what is under it stays there.
    if (sky.touched.value) return;
    if (!m.value) {
      if (!ok) return;
      sky.fly.value = null; sky.speed.value = null; sky.following.value = false;
      m.value = newMotion(sky.view.value);
    }
    const s = m.value, view = turn(s, { now, dt, p: pitch, heading, rate: pose.rate.value, ok, still });
    sky.overhead.value = s.hold === 'up';
    const before = sky.turning.value;
    sky.turning.value = s.rest || s.lost ? 'rest' : 'turn';
    if (view !== sky.view.value && (!lowPower || sky.turning.value !== before || now - shown.value >= TUNE.LOW_TURN_MS)) { shown.value = now; sky.view.value = view; }
  });
  useEffect(() => { onCompass('waiting'); sky.steer.value = true; return () => sky.unsteer(); }, []);
  useEffect(() => { if (!pose.available) onAbsent(); }, [pose.available]);
  return null;
}
