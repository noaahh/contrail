import { direction, height } from '@core/words.js';
import { landmarkCue } from '@core/landmarks.js';
import type { Cue as Said, Plane } from '../passes/cue';
import { cap, hhmm, inTime, moving, overhead, type Where } from '../passes/words';
import type { Cue } from './guidance';
import type { Landmark } from '../state/settings';

// What Find says, from the plane (passes/cue.ts) and the guide. One place, so an override of the
// table "Time and data rules" always wins over a direction.
export type Follow = 'phone' | 'waiting' | 'unsure' | 'off' | 'hand' | 'words';
export type FindWords = { title: string; line: string; back: boolean; settings: boolean; guiding: boolean };
const TURN: Partial<Record<Cue, string>> = { right: 'Turn right', left: 'Turn left', up: 'Tilt up', down: 'Tilt down' };
export const short = (w: Where) => (overhead(w) ? 'Almost straight overhead' : `${cap(direction(w.bearing))} · ${height(w.elevation, true)}`);
const face = (w: Where) => (overhead(w) ? 'Look almost straight overhead.' : `Face ${direction(w.bearing)} and look ${height(w.elevation, true)}.`);

export function findWords({ plane: p, said, cue, follow, now, landmarks = [] }: { plane: Plane; said: Said; cue: Cue; follow: Follow; now: number; landmarks?: Landmark[] }): FindWords {
  const out = { back: said.back, settings: false, guiding: false };
  if (said.aim == null) return { ...out, title: said.status ?? (said.kind === 'paused' ? 'Updates delayed' : 'No clear view predicted.'), line: said.status ? said.line : 'Watch the sky for now.' };
  const target: Where = said.aim === 'opening' && p.opening ? p.opening : p.now, motion = moving(p.motion);
  if (follow === 'off') return { ...out, title: 'Compass off', line: face(target), settings: true };
  if (follow === 'unsure') return { ...out, title: 'Compass uncertain', line: `Step away from metal. ${overhead(target) ? face(target) : `Face ${direction(target.bearing)}.`}` };
  if (follow === 'words' || follow === 'hand') {
    if (overhead(target)) return { ...out, title: 'Look almost straight overhead', line: motion ?? 'It is nearly above you.' };
    return { ...out, title: `Face ${direction(target.bearing)}`, line: `Look ${height(target.elevation)}.` };
  }
  if (follow === 'waiting' || cue === 'raise' || cue === 'none') return { ...out, title: 'Raise your phone', line: 'Point the back toward the sky.' };
  const beside = landmarkCue(landmarks, target.bearing, target.elevation) as string | null;
  if (cue === 'locked') return { ...out, guiding: true, title: 'Look up here', line: [said.kind === 'turning' ? 'Turning · timing uncertain' : motion, height(target.elevation, true)].filter(Boolean).join(' · ') };
  if (cue === 'watch') return { ...out, guiding: true, title: 'Watch here', line: `Expected at ${hhmm(p.opening!.at)}${overhead(target) ? '' : ` · ${direction(target.bearing)}`}` };
  return { ...out, guiding: true, title: TURN[cue]!, line: said.kind === 'turning' ? said.status! : beside ? `${beside} · ${height(target.elevation, true)}` : short(target) };
}
// The pill at the top: whose sky, which plane, and when.
export const findPill = (place: string, p: Plane, said: Said, now: number) =>
  [place, p.name, said.aim === 'live' ? (said.time ?? (said.lock ? 'Look now' : null)) : said.aim === 'opening' ? inTime(p.opening!.at - now) : null].filter(Boolean).join(' · ');

// For VoiceOver: "Turn right about 30 degrees". Said when the way or its band changes, never every second.
export function spoken(cue: Cue, right: number, up: number, p: Plane): string | null {
  const about = (d: number) => `about ${Math.max(5, Math.round(Math.abs(d) / 5) * 5)} degrees`, motion = moving(p.motion);
  if (cue === 'locked') return ['Look here.', motion && `${motion}.`].filter(Boolean).join(' ');
  if (cue === 'watch') return `Watch here. Expected at ${hhmm(p.opening!.at)}.`;
  if (cue === 'raise') return 'Raise your phone.';
  return TURN[cue] ? `${TURN[cue]} ${about(cue === 'right' || cue === 'left' ? right : up)}` : null;
}
