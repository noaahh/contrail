import { useEffect } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import { quatOf, type Quat } from '../sky/camera';
import type { Pose } from './usePose';

// The browser build has no attitude: the screenshots set window.__pose = { heading, pitch, accuracy },
// and read in window.__sensors how many are listening.
export function usePose(_correction: number): Pose {
  const q = useSharedValue<Quat | null>(null), at = useSharedValue(NaN), rate = useSharedValue(0), accuracy = useSharedValue<number | null>(null);
  useEffect(() => {
    const g = globalThis as any;
    g.__sensors = (g.__sensors ?? 0) + 1;
    const t = setInterval(() => {
      const p = (globalThis as any).__pose;
      if (!p) return;
      q.value = quatOf(p); at.value = Date.now(); accuracy.value = p.accuracy ?? null;
    }, 30);
    return () => { clearInterval(t); g.__sensors--; };
  }, []);
  return { q, at, rate, accuracy, available: true };
}
