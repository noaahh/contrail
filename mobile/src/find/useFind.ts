import { useEffect, useRef, useState } from 'react';
import { useAnimatedReaction, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { project } from '@core/projection.js';
import type { Cue as Say } from '../passes/cue';
import { FOV, frameOn, offAxis, phoneAxes, phoneCamera } from '../sky/camera';
import { whereAt } from '../sky/paint';
import type { Sky } from '../sky/useSky';
import { guide, newGuide, newTrust, START_MS, trust, type Cue } from './guidance';
import { tapAt } from './haptics';
import type { Pose } from './usePose';
import type { Follow } from './words';

// Find on the UI thread: from the phone's attitude to the camera, the reticle and the taps, once a
// frame. React hears only when the words change.
export type Way = { cue: Cue; follow: Follow; right: number; up: number };
const ARROW_R = 76, FADE_MS = 3000;

export function useFind({ sky, pose, said, on, taps, lowered }: {
  sky: Sky; pose: Pose; said: Say; on: boolean; // on: sensors may turn the sky (consent, permission, not by hand)
  taps: boolean; lowered: boolean;              // lowered: spotted, or a place nothing may be guided from
}) {
  const [way, setWay] = useState<Way>({ cue: 'none', follow: 'waiting', right: 0, up: 0 });
  const aim = useSharedValue({ aim: said.aim, lock: said.lock, on, taps, lowered });
  useEffect(() => { aim.value = { aim: said.aim, lock: said.lock, on, taps, lowered }; }, [said.aim, said.lock, on, taps, lowered]);
  const t = useSharedValue(newTrust()), g = useSharedValue(newGuide());
  const out = useSharedValue<Way>({ cue: 'none', follow: 'waiting', right: 0, up: 0 });
  const began = useSharedValue(-1), lockedAt = useSharedValue(-1), shine = useSharedValue(1), settled = useSharedValue(0);

  const s = sky;
  useFrameCallback((f) => {
    'worklet';
    const now = Date.now(), dt = Math.min(100, f.timeSincePreviousFrame ?? 16), a = aim.value, q = pose.q.value;
    if (began.value < 0) began.value = now;
    if (!a.on) {
      s.attitude.value = null; s.mark.value = null; t.value = newTrust(); g.value = newGuide(); began.value = -1;
      return;
    }
    const axes = q ? phoneAxes(q) : null, R = 180 / Math.PI;
    const pitch = axes ? Math.asin(Math.max(-1, Math.min(1, axes.f[2]))) * R : -90, heading = axes ? Math.atan2(axes.f[0], axes.f[1]) * R : 0;
    const ok = trust(t.value, { now, poseAt: pose.at.value, north: !!q, accuracy: pose.accuracy.value, heading, level: pitch, rate: pose.rate.value, dt });
    // An uncertain compass freezes the sky; it does not spin it.
    s.attitude.value = ok ? q : null;
    if (ok && g.value.raised && !s.phone.value) { s.held.value = null; s.phone.value = true; }

    const scene = s.scene.value, id = s.chosen.value, server = now + s.skew.value;
    const plane = scene?.planes.find((p) => p.id === id);
    const d = a.aim === 'live' ? (scene && plane ? whereAt(scene, plane, server).d : null) : a.aim === 'opening' && scene?.opening?.id === id ? scene!.opening!.dir : null;
    let arrow: number | null = null, ring = false, cue: Cue = 'none', right = 0, up = 0;
    if (axes && d) {
      // Words about level axes, whatever way the phone is rolled.
      const h = heading / R, r = [Math.cos(h), -Math.sin(h), 0], fw = axes.f, u = [r[1] * fw[2] - r[2] * fw[1], r[2] * fw[0] - r[0] * fw[2], r[0] * fw[1] - r[1] * fw[0]];
      const off = offAxis({ f: fw, r, u }, d), wait = a.aim === 'opening' && scene!.opening!.at - server > 300000;
      const said = guide(g.value, { now, ok: ok && !a.lowered, pitch, aim: a.aim, canLock: a.lock, rough: wait || !a.taps, error: off.error, right: off.right, up: off.up, height: Math.atan2(d[2], Math.hypot(d[0], d[1])) * R });
      cue = said.cue; right = off.right; up = off.up;
      if (said.tap) scheduleOnRN(tapAt, said.tap, now);
      if (ok && s.held.value) {
        // On the screen the arrow follows the picture, roll and all.
        const cam = phoneCamera(s.held.value, FOV, s.frame.value), p = project(cam, d[0], d[1], d[2], {}) as { x: number; y: number; ok: boolean };
        const on2 = p.ok && Math.hypot(p.x - cam.cx, p.y - cam.cy) < ARROW_R;
        ring = on2;
        if (!on2 && !a.lowered) { const o = offAxis(cam, d); arrow = p.ok ? Math.atan2(p.x - cam.cx, cam.cy - p.y) : Math.atan2(o.right, o.up); }
      }
    } else if (axes) cue = guide(g.value, { now, ok: false, pitch, aim: null, canLock: false, rough: true, error: 180, right: 0, up: 0, height: 0 }).cue;
    // The arcs settle on amber. A while after that, at night, they step back.
    const locked = cue === 'locked';
    settled.value += ((locked ? 1 : 0) - settled.value) * (1 - Math.exp(-dt / 90));
    if (locked) { if (lockedAt.value < 0) lockedAt.value = now; } else lockedAt.value = -1;
    const faded = locked && now - lockedAt.value > FADE_MS && s.backdrop.value?.now.phase === 'night';
    shine.value += ((faded ? 0.65 : 1) - shine.value) * (1 - Math.exp(-dt / 150));
    s.mark.value = { arrow: locked || !ok ? null : arrow, locked: settled.value, alpha: shine.value, ring };
    // Until the first reading there is nothing to complain about.
    const follow: Follow = ok ? 'phone' : now - began.value < START_MS + 500 ? 'waiting' : 'unsure';
    out.value = { cue: ok || !axes ? cue : 'none', follow, right, up };
  });
  const last = useRef('');
  const hear = (w: Way) => { const k = `${w.cue} ${w.follow}`; if (k !== last.current) { last.current = k; setWay(w); } };
  useAnimatedReaction(() => `${out.value.cue} ${out.value.follow}`, (now, was) => { if (now !== was) scheduleOnRN(hear, out.value); });
  useEffect(() => { if (!on) last.current = ''; }, [on]);
  return { way, shine: useDerivedValue(() => shine.value) };
}
// Without a compass the sky is held on the target.
export const staticView = (bearing: number, elevation: number, width: number, height: number) => frameOn(bearing, elevation, { width, height, top: 0, bottom: 0 });
