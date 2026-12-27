import { Skia, AlphaType, ColorType, type SkImage } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Easing, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { TEX } from '@core/sky-color.js';
import type { Session } from '../state/session';
import type { Scene } from '../engine/engine';
import { skyline } from '../engine/horizon';
import { between, cameraOf, coast, drag, FOV, frameOn, phoneCamera, PITCH, quatOf, slerp, type Camera, type Frame, type Quat, type View } from './camera';
import { planePath, whereAt, type Backdrop, type Kit, type Mark, type Ridge } from './paint';
import { TUNE } from './motion';
import { HILLS, SKY } from './shader';

// What the sky shows and where it looks, all in shared values: gestures, coasting, flying to a
// plane and the phone's own attitude run on the UI thread, and React only hears when a plane is
// chosen or the view was left by hand.
export const SETTLE = { duration: 280, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
const FLY_MS = 450, TAU_MS = 80, BLEND_MS = 300;

const pixels = (bytes: Uint8Array, width: number, height: number): SkImage =>
  Skia.Image.MakeImage({ width, height, alphaType: AlphaType.Opaque, colorType: ColorType.RGBA_8888 }, Skia.Data.fromBytes(bytes), width * 4)!;

const compile = (name: string, src: string) => {
  const e = Skia.RuntimeEffect.Make(src);
  if (!e) throw new Error(`${name} shader did not compile`);
  return e;
};

export type Sky = ReturnType<typeof useSky>;
// The phone points at the ground: back to a level sky in the direction it had.
export function lowerSky(s: Pick<Sky, 'cam' | 'view' | 'phone' | 'held' | 'flyTo'>) {
  'worklet';
  const c = s.cam.value;
  s.view.value = { heading: c.heading, pitch: Math.max(-20, c.pitch), fov: c.fov };
  s.phone.value = false; s.held.value = null;
  s.flyTo({ heading: c.heading, pitch: PITCH, fov: FOV });
}
export function useSky(session: Session, size: { width: number; height: number }, o: { top: number; heading: number; still: boolean; lowPower: boolean; onMoved: () => void; onGaze: (dir: number[], overhead: boolean) => void }) {
  const kit = useMemo<Kit | null>(() => { try { return { sky: compile('sky', SKY), hills: compile('hills', HILLS), plane: planePath() }; } catch (e) { console.warn(e); return null; } }, []);
  const scene = useSharedValue<Scene | null>(null), backdrop = useSharedValue<Backdrop | null>(null);
  const ridges = useSharedValue<{ now: Ridge; next: Ridge; since: number } | null>(null);
  const skew = useSharedValue(0);
  const view = useSharedValue<View>({ heading: o.heading, pitch: PITCH, fov: FOV });
  const cover = useSharedValue(0);                 // points the sheet covers
  const chosen = useSharedValue<string | null>(null);
  const following = useSharedValue(false);         // keep the chosen plane in view
  const fly = useSharedValue<{ from: View; to: View; t0: number; ms: number } | null>(null);
  const speed = useSharedValue<{ vx: number; vy: number; x: number; y: number; t0: number } | null>(null);
  const busy = useSharedValue(0);                  // fingers on the sky
  const covered = useSharedValue(false);           // under a large sheet or the map: nothing is drawn
  const finding = useSharedValue(false);           // Find or Identify: the axis is the middle of the screen
  const alone = useSharedValue(false);             // Find: only the plane you are looking for
  const phone = useSharedValue(false);             // the phone's attitude turns the camera
  const steer = useSharedValue(false);             // the phone turns the view (Turning.tsx); a drag takes it back at once
  const turning = useSharedValue<'rest' | 'turn' | null>(null), overhead = useSharedValue(false);
  const touched = useSharedValue(false);           // a finger is down, moving or not
  const mark = useSharedValue<Mark | null>(null);  // the reticle
  const attitude = useSharedValue<Quat | null>(null); // the latest true-north attitude, null without one
  const held = useSharedValue<Quat | null>(null);  // smoothed
  const tick = useSharedValue(0);
  const lastDraw = useSharedValue(0), lastGaze = useSharedValue(0), facing = useSharedValue(-1);
  const { width, height } = size, { top, still, lowPower } = o;

  const frame = useDerivedValue<Frame>(() => ({ width, height, top: finding.value ? 0 : top, bottom: finding.value ? 0 : cover.value }));
  const cam = useDerivedValue<Camera>(() => (phone.value && held.value ? phoneCamera(held.value, FOV, frame.value) : cameraOf(view.value, frame.value)));

  const gaze = useRef(o.onGaze), moved = useRef(o.onMoved);
  gaze.current = o.onGaze; moved.current = o.onMoved;
  const sayGaze = useCallback((d: number[], up: boolean) => gaze.current(d, up), []), sayMoved = useCallback(() => moved.current(), []);

  useFrameCallback((f) => {
    'worklet';
    const dt = f.timeSincePreviousFrame ?? 16, now = f.timestamp;
    if (covered.value) return;
    let moving = busy.value > 0 || turning.value === 'turn';
    // Started from the JS thread, or from a touch: the clock of the frames begins with the first one.
    if (fly.value && fly.value.t0 < 0) fly.value = { ...fly.value, t0: now };
    if (speed.value && speed.value.t0 < 0) speed.value = { ...speed.value, t0: now };
    if (ridges.value && ridges.value.since < 0) ridges.value = { ...ridges.value, since: now };
    if (phone.value && attitude.value) {
      held.value = held.value ? slerp(held.value, attitude.value, 1 - Math.exp(-dt / TAU_MS)) : quatOf(view.value);
      moving = true;
    } else if (fly.value) {
      const { from, to, t0, ms } = fly.value, k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
      view.value = between(from, to, e);
      if (k >= 1) fly.value = null;
      moving = true;
    } else if (speed.value) {
      const s = speed.value, ms = now - s.t0, k = coast(Math.hypot(s.vx, s.vy), ms) / (Math.hypot(s.vx, s.vy) || 1);
      if (!k) speed.value = null;
      else view.value = drag(view.value, frame.value, s.x, s.y, (s.vx * k * dt) / 1000, (s.vy * k * dt) / 1000);
      moving = true;
    } else if (following.value && chosen.value && scene.value && !busy.value) {
      // Follow only as far as needed: the plane drifts, and the view moves when it nears the edge.
      const p = scene.value.planes.find((x) => x.id === chosen.value);
      if (p) {
        const d = whereAt(scene.value, p, Date.now() + skew.value).d, R = 180 / Math.PI;
        const to = frameOn(Math.atan2(d[0], d[1]) * R, Math.atan2(d[2], Math.hypot(d[0], d[1])) * R, frame.value, view.value.fov);
        view.value = between(view.value, to, 1 - Math.exp(-dt / 500));
      }
    }
    if (ridges.value && now - ridges.value.since < BLEND_MS + 50) moving = true;
    // At rest the planes drift slowly: ten frames a second show it, and the phone stays cool.
    if (moving ? !lowPower || phone.value || busy.value > 0 || now - lastDraw.value >= TUNE.LOW_TURN_MS : now - lastDraw.value >= (lowPower && turning.value ? TUNE.LOW_IDLE_MS : TUNE.IDLE_MS)) { lastDraw.value = now; tick.value = now; }
    // The words for where it looks change with the picture, not up to a second later.
    const f3 = cam.value.f, sector = overhead.value ? 8 : Math.round((Math.atan2(f3[0], f3[1]) * 4) / Math.PI + 8) % 8;
    if (sector !== facing.value || now - lastGaze.value > 1000) { lastGaze.value = now; facing.value = sector; scheduleOnRN(sayGaze, [...f3], overhead.value); }
  });

  // What the engine says becomes shared values; pictures are made here, once per change.
  useEffect(() => {
    let ridge: Ridge | null = null;
    session.attach({
      scene(s) { skew.value = session.clock.now() - Date.now(); scene.value = s; },
      heavens(h) { backdrop.value = { now: { ...h, texture: new Uint8Array(0) }, sky: pixels(h.texture, TEX.W, TEX.H) }; },
      horizon(h, blocked, dim) {
        const s = skyline(h, blocked), next = { image: pixels(s.bytes, s.width, s.height), dim };
        const before = ridge ?? next;
        ridge = next;
        ridges.value = { now: before, next, since: -1 };
      },
    });
    return () => session.attach(null);
  }, [session]);

  const flyTo = useCallback((to: View) => {
    'worklet';
    speed.value = null; steer.value = false;
    if (still) { view.value = to; fly.value = null; return; }
    fly.value = { from: view.value, to, t0: -1, ms: FLY_MS };
  }, [still]);

  // The same object from one render to the next: worklets and the canvas take it along.
  return useMemo(() => ({
    kit, scene, backdrop, ridges, skew, view, cover, chosen, following, fly, speed, busy, covered, finding, alone, phone, steer, turning, overhead, touched, mark, attitude, held, tick, frame, cam, flyTo, sayMoved,
    // Pointing is over. Said once more as Find and Identify go: their last frame may come after the first.
    release() { scheduleOnUI(() => { 'worklet'; phone.value = false; attitude.value = null; held.value = null; mark.value = null; }); },
    unsteer() { scheduleOnUI(() => { 'worklet'; steer.value = false; turning.value = null; overhead.value = false; }); },
    // Show a direction well: a plane just chosen, or where a pass will start.
    // bottom: what the sheet will cover by then.
    face(az: number, el: number, bottom: number, follow = false) { flyTo(frameOn(az, el, { width, height, top, bottom }, FOV)); following.value = follow; },
  }), [kit, flyTo, width, height, top]);
}
export type { SharedValue };
