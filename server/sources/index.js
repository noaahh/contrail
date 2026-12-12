// A source has an id, a kind, `own` (your receiver: drives "your antenna" and the coverage plot),
// a poll interval and pull(), which resolves to { aircraft: normalized list, stats?: { msgRate } }.
// The feed (server/feed.js) owns the scheduling, staleness and merging.
import { adsbApi } from './adsb-api.js';
import { readsb } from './readsb.js';

const KINDS = { readsb, 'adsb-api': adsbApi };

// defs: config.sources, already validated (server/config.js).
export const createSources = (config) => config.sources.map((def) => KINDS[def.kind](def, config));
