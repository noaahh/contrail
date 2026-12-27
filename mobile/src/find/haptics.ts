import * as Haptics from 'expo-haptics';
import { LATE_MS } from './guidance';

// One tap of the guidance. due: when it was meant to be felt; one that comes late is dropped.
export function tapAt(kind: 'light' | 'medium', due: number) {
  if (Date.now() - due > LATE_MS) return;
  void Haptics.impactAsync(kind === 'light' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
