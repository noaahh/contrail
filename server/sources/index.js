// A source has an id, a kind, `own` (your receiver: drives "your antenna" and the coverage plot),
// a poll interval and pull(), which resolves to { aircraft: normalized list, stats?: { msgRate },
// reception?: server/aircraft.js reception() }. `can` says what it offers beyond the aircraft, so
// nothing further on has to know its kind: reception (how each aircraft is heard), stats (the
// message rate), frames (the raw messages, no source has them yet). docs/station.md has the idea.
// The feed (server/feed.js) owns the scheduling, staleness and merging.
import { adsbApi } from './adsb-api.js';
import { readsb } from './readsb.js';

const KINDS = { readsb, 'adsb-api': adsbApi };

// defs: config.sources, already validated (server/config.js).
export const createSources = (config) => config.sources.map((def) => KINDS[def.kind](def, config));
