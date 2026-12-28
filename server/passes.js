// Pass recorder: notices aircraft passing over home from the positions the sources report,
// whether or not a browser is open. A pass is one visit within passKm; its row holds the
// observed closest approach (between two reports the track is taken as a straight line, so a
// 10 s public feed still finds the closest point), not a prediction. It is written once the
// aircraft has left (beyond passKm plus a margin) or gone quiet, if it was visible from home at
// its closest: at least minElevDeg up and not behind a blocked sector, as "Next overhead" decides.
import { FT, R_EARTH as R } from '../core/geo.js';
import { visible } from '../core/predict.js';

const RAD = Math.PI / 180;
const MARGIN_M = 1000; // hysteresis: wobbling around the edge of the circle is not a new pass
export const QUIET_MS = 2 * 60000; // no report for this long: the pass is over (landed, out of range)
// Reports further apart are not joined by a straight line. A public feed backing off after a 429
// leaves gaps of 30-60 s, long enough to jump over home.
const MAX_GAP_MS = 90000;

// home: { lat, lon, alt (m) }; onPass(row) gets every finished, visible pass.
export function createPassRecorder({ home, passKm, minElevDeg, blocked = [], onPass }) {
  const passM = passKm * 1000;
  const tracks = new Map(); // hex -> { last, pass, a }
  const local = (a, alt) => ({
    x: (a.lon - home.lon) * RAD * R * Math.cos(home.lat * RAD), y: (a.lat - home.lat) * RAD * R, alt,
  });
  const look = (p) => {
    const dist = Math.hypot(p.x, p.y);
    return { dist, bearing: (Math.atan2(p.x, p.y) / RAD + 360) % 360, elev: Math.atan2(p.alt - home.alt, dist) / RAD };
  };

  // Closest point to home on the straight segment from a to b (both { x, y, alt, t }).
  function closest(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
    const k = d2 ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / d2)) : 1;
    return { x: a.x + dx * k, y: a.y + dy * k, alt: a.alt + (b.alt - a.alt) * k, t: a.t + (b.t - a.t) * k };
  }

  function finish(track) {
    const pass = track.pass;
    track.pass = null;
    if (!pass || !visible(pass.best.bearing, pass.best.elev, minElevDeg, blocked)) return;
    const a = track.a;
    onPass({
      at: Math.round(pass.best.t), firstAt: pass.firstAt, lastAt: pass.lastAt, hex: a.hex,
      callsign: pass.callsign, registration: a.r ?? null, type: a.t ?? null, model: a.desc ?? null,
      dist: pass.best.dist, elev: pass.best.elev, maxElev: pass.maxElev, alt: pass.best.alt, bearing: pass.best.bearing,
      src: pass.best.src, own: pass.own,
    });
  }

  // list: one source's normalized aircraft (server/aircraft.js); own: it is your receiver.
  function observe(list, { own = false } = {}, now = Date.now()) {
    for (const a of list) {
      const altFt = a.alt_geom ?? a.alt_baro;
      if (a.alt_baro === 'ground' || typeof altFt !== 'number' || !Number.isFinite(a.pos_at)) continue;
      let track = tracks.get(a.hex);
      if (!track) tracks.set(a.hex, track = { last: null, pass: null, a });
      // Sources overlap: only a newer report than the last one, from whichever source, counts.
      if (track.last && a.pos_at <= track.last.t) continue;
      const p = { ...local(a, altFt * FT), t: a.pos_at, src: a.src };
      const c = track.last && p.t - track.last.t <= MAX_GAP_MS ? { ...closest(track.last, p), src: a.src } : p;
      track.last = p;
      track.a = a;
      const here = look(p), near = look(c);
      if (track.pass && here.dist > passM + MARGIN_M) { // left: count the way out, then close it
        if (near.dist < track.pass.best.dist) track.pass.best = { ...c, ...near };
        finish(track);
        continue;
      }
      if (!track.pass && near.dist >= passM) continue;
      const pass = track.pass ??= { firstAt: Math.round(c.t), best: { ...c, ...near }, maxElev: -90, own: false, callsign: null };
      if (near.dist < pass.best.dist) pass.best = { ...c, ...near };
      pass.maxElev = Math.max(pass.maxElev, near.elev, here.elev);
      pass.lastAt = p.t;
      pass.own ||= own;
      pass.callsign = a.flight?.trim() || pass.callsign;
    }
    sweep(now);
  }

  // Aircraft that went quiet: finish their pass, forget them.
  function sweep(now = Date.now()) {
    for (const [hex, track] of tracks) if (now - track.last.t > QUIET_MS) {
      finish(track);
      tracks.delete(hex);
    }
  }

  // Shutting down: write what is in progress (it is merged with the rest of the pass after a restart).
  const flush = () => { for (const track of tracks.values()) finish(track); };

  return { observe, sweep, flush, active: () => [...tracks.values()].filter((t) => t.pass).length };
}
