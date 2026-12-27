import { useEffect, useRef, useState } from 'react';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { offAxis } from '../sky/camera';
import { whereAt } from '../sky/paint';
import { lowerSky, type Sky } from '../sky/useSky';
import { attitudeOf } from './attitude';
import { newTrust, START_MS, LOWER, RAISE } from './guidance';
import { idle, match, newMatcher, within, type Match } from './match';
import type { Pose } from './usePose';

// Identify on the UI thread: the phone turns the sky, and ten times a second the planes near its
// axis are ranked. React hears when the answer changes, with how far each of them is off.
export type Off = { id: string; right: number; up: number; dist: number };
export type Seen = Match & { state: 'waiting' | 'raise' | 'unsure' | 'on'; off: Off[] };
const EACH_MS = 100, FAR_M = 100000;

export function useIdentify({ sky, pose, on, loading, onIdle }: { sky: Sky; pose: Pose; on: boolean; loading: boolean; onIdle: () => void }) {
  const [seen, setSeen] = useState<Seen>({ state: 'waiting', kind: 'steady', ids: [], off: [] });
  const t = useSharedValue(newTrust()), m = useSharedValue(newMatcher()), began = useSharedValue(-1), last = useSharedValue(0), raised = useSharedValue(false), key = useSharedValue('');
  const ended = useRef(onIdle);
  ended.current = onIdle;
  const say = useRef((s: Seen) => setSeen(s)).current, end = useRef(() => ended.current()).current;
  const s = sky;
  useFrameCallback((f) => {
    'worklet';
    const now = Date.now(), dt = Math.min(100, f.timeSincePreviousFrame ?? 16);
    if (!on) { s.attitude.value = null; s.mark.value = null; return; }
    if (began.value < 0) began.value = now;
    const { axes, pitch, heading, ok } = attitudeOf(pose, t, now, dt), R = 180 / Math.PI;
    raised.value = pitch > (raised.value ? LOWER : RAISE);
    s.attitude.value = ok ? pose.q.value : null;
    if (ok && raised.value && !s.phone.value) { s.held.value = null; s.phone.value = true; }
    if (axes && !raised.value && s.phone.value) lowerSky(s);
    s.mark.value = { arrow: null, locked: 0, alpha: 1, ring: false };
    if (now - last.value < EACH_MS) return;
    last.value = now;
    const state: Seen['state'] = ok ? (raised.value ? 'on' : 'raise') : now - began.value < START_MS + 500 ? 'waiting' : 'unsure';
    let r: Match = { kind: 'steady', ids: [] }, off: Off[] = [];
    if (state === 'on' && axes) {
      const h = heading / R, right = [Math.cos(h), -Math.sin(h), 0], fw = axes.f, up = [right[1] * fw[2] - right[2] * fw[1], right[2] * fw[0] - right[0] * fw[2], right[0] * fw[1] - right[1] * fw[0]];
      const scene = s.scene.value, all: { id: string; error: number }[] = [], where: Off[] = [];
      for (const p of scene && !scene.dim ? scene.planes : []) {
        const w = whereAt(scene!, p, now + s.skew.value);
        if (w.hidden > 0.5 || !p.inView || p.dist > FAR_M) continue;
        const o = offAxis({ f: fw, r: right, u: up }, w.d);
        all.push({ id: p.id, error: o.error }); where.push({ id: p.id, right: o.right, up: o.up, dist: p.dist });
      }
      r = match(m.value, now, fw, all, within(pose.accuracy.value, loading));
      off = r.ids.map((id) => { 'worklet'; return where.find((x) => x.id === id) ?? { id, right: 0, up: 0, dist: 0 }; });
      if (idle(m.value, now)) scheduleOnRN(end);
    } else m.value = newMatcher();
    const k = `${state} ${r.kind} ${r.ids.join(' ')}`;
    if (k !== key.value) { key.value = k; scheduleOnRN(say, { ...r, state, off }); }
  });
  useEffect(() => s.release, []);
  return seen;
}
