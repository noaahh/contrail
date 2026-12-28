// A public readsb-derived v2 API, queried for everything within the radius around home:
// {url}/point/{lat}/{lon}/{nm}. adsb.lol by default; airplanes.live (https://api.airplanes.live/v2)
// answers the same way. An apiKey goes in the x-api-key header, never into the snapshot.
import { getJson, honest, normalize } from '../aircraft.js';

export function adsbApi(def, { location, radiusNm }) {
  const where = `${def.url.replace(/\/+$/, '')}/point/${location.lat}/${location.lon}/${Math.ceil(radiusNm)}`;
  const headers = def.apiKey ? { 'x-api-key': def.apiKey } : {};
  return {
    id: def.id, kind: 'adsb-api', own: def.own, simulated: !!def.simulated, intervalMs: def.intervalMs, whenIdle: def.whenIdle,
    can: { frames: false, reception: false, stats: false },
    async pull() { return { aircraft: normalize(honest(await getJson(where, headers), def), def.id) }; },
  };
}
