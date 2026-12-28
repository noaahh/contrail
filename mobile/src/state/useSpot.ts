import { useState } from 'react';
import type { Plane } from '../passes/cue';
import { seenPlace } from '../lib/place';
import { success } from '../find/haptics';
import { useLog, useSession } from './session';

// "Spotted it" for one plane: a mark made here can be taken back, an earlier one only looked at.
export function useSpot(plane: Plane | null) {
  const { log, location, config, clock } = useSession(), book = useLog();
  const [mine, setMine] = useState<Record<string, string>>({}), [failed, setFailed] = useState(false);
  const had = plane ? log.spotted(plane) : null;
  const undo = !!plane && !!had && (mine[plane.id] === had.id || !!mine[plane.id]);
  return {
    state: undo ? 'undo' : had ? 'already' : 'none', failed,
    id: had?.id,
    waiting: !!had && book.waiting.has(had.id),
    title: undo ? 'Spotted · Undo' : had ? 'Already spotted' : 'Spotted it',
    press(): boolean {
      if (!plane) return false;
      setFailed(false);
      if (had) {
        if (!undo) return false;
        if (!log.remove(had.id)) { setFailed(true); return false; }
        setMine(({ [plane.id]: _, ...rest }) => rest);
        return false;
      }
      const id = log.mark(plane, seenPlace(location.get().where, config.location, clock.now()));
      if (!id) { setFailed(true); return false; }
      setMine((m) => ({ ...m, [plane.id]: id }));
      success();
      return true;
    },
  } as const;
}
export type Spot = ReturnType<typeof useSpot>;
