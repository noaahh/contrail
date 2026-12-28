import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { airportMiddle } from '@core/airports.js';
import { distance, NM } from '@core/geo.js';
import { phaseOf } from '@core/theme.js';
import { useEngine, useLocation, useSession } from '../state/session';
import { useSettings } from '../state/settings';
import type { Phase } from '../engine/heavens';
import { choose } from '../screens/Place';
import { Glass, Round, T } from '../ui/kit';
import type { MapHandle } from './Canvas';
import { MapLayer } from './MapLayer';
import { fitBoth, inward, outward, toScreen, zoomFor, type Frame, type MapView } from './mercator';
import { airportWords, liveOverlay, planeLine, under } from './overlay';

// The same planes from above. It keeps its own view, watches nothing the sky does not watch
// already, and moving it never moves where you stand.
export type Kept = { view: MapView; moved: boolean } | null;
const SHOWN_M = 30000;

export function LiveMap({ frame, chosen, look, keep, paused, onSelect }: { paused: boolean; frame: Frame; chosen: string | null; look: { heading: number; fov: number }; keep: RefObject<Kept>; onSelect: (id: string | null) => void }) {
  const { engine, config } = useSession(), e = useEngine(), { where } = useLocation(), { lowPower } = useSettings(), map = useRef<MapHandle>(null);
  const [, beat] = useState(0), [info, setInfo] = useState<{ title: string; line: string } | null>(null), [moved, setMoved] = useState(!!keep.current?.moved), radiusM = config.radiusNm * NM;
  const me = useMemo(() => ({ lat: e.location.lat, lon: e.location.lon }), [e.location.lat, e.location.lon]);
  const whole = (): MapView => ({ ...me, zoom: zoomFor(Math.min(SHOWN_M, radiusM), Math.max(120, Math.min(frame.width, frame.height - frame.top - frame.bottom) / 2 - 24), me.lat) });
  const view = useRef<MapView>(keep.current?.view ?? whole());
  // Planes move four times a second here; the names and rings are thought over as often, or while you move the map.
  useEffect(() => { if (paused) return; const t = setInterval(() => beat((n) => n + 1), lowPower ? 1000 : 250); return () => clearInterval(t); }, [lowPower, paused]);
  const last = useRef(0);
  const onView = (v: MapView, byHand: boolean) => {
    view.current = v;
    if (byHand && !moved) setMoved(true);
    keep.current = { view: v, moved: moved || byHand };
    if (Date.now() - last.current > 100) { last.current = Date.now(); beat((n) => n + 1); }
  };
  const planes = engine.onMap(), aim = planes.find((p) => p.id === chosen);
  // Both of you with room for the name below and the credits: thought out in a lower frame, shown in this one.
  const fitted = (to: { lat: number; lon: number }) => { const f = { ...frame, bottom: frame.bottom + 56 }; return inward(outward(fitBoth(me, to, f, 36, whole().zoom + 1.5), f), frame); };
  const frameIt = () => { setMoved(false); keep.current = { view: view.current, moved: false }; map.current?.fly(aim ? fitted(aim) : whole()); };
  // A plane just chosen, or you walked on: shown well once, unless you had moved the map yourself.
  const first = useRef(true), was = useRef(chosen);
  useEffect(() => {
    const fresh = chosen !== was.current;
    was.current = chosen;
    if (first.current) { first.current = false; if (keep.current && !(chosen && !keep.current.moved)) return; }
    if (chosen ? fresh || !moved : !moved && !fresh) frameIt();
  }, [chosen, me, frame.bottom]);

  const phase = phaseOf(e.sunAlt) as Phase, dark = phase === 'dusk' || phase === 'night', p = where.place, fix = where.fix;
  const overlay = liveOverlay({
    me: { ...me, kind: p.kind === 'picked' ? 'picked' : e.at.atHome ? 'home' : 'here' }, home: config.location, radiusM, look, airports: e.airports, planes, chosen, next: e.featured?.id ?? null, dark, dim: e.feed.state === 'delayed',
    device: fix && !fix.reduced && distance(me, fix) > 100 ? { lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy } : null,
  }, view.current, frame);
  function tap(x: number, y: number) {
    const hit = under(planes, view.current, frame, x, y);
    setInfo(null);
    if (hit.length === 1) return onSelect(hit[0].id);
    if (hit.length > 1) { const all = hit.map((h) => ({ id: h.id, text: planeLine({ ...engine.find(h.id), name: h.name || 'Unknown aircraft' }) })); return choose('', all.map((a) => a.text), (i) => onSelect(all[i].id)); }
    const field = e.airports.find((a) => { const m = airportMiddle(a), q = m && toScreen(view.current, frame, m.lat, m.lon); return q && Math.hypot(q.x - x, q.y - y) < 28; });
    if (field) setInfo(airportWords(field)); else onSelect(null);
  }
  const far = distance(view.current, me) > radiusM, none = e.feed.state === 'live' && !planes.length;
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={StyleSheet.absoluteFill} accessible accessibilityRole="adjustable" accessibilityLabel={`Map, ${planes.length} planes. Open Sky timeline for a list.`} accessibilityHint="Zooms" accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(a) => map.current?.fly({ ...view.current, zoom: view.current.zoom + (a.nativeEvent.actionName === 'increment' ? 1 : -1) })}>
        <MapLayer ref={map} style={config.map} dark={dark} phase={phase} frame={frame} start={view.current} overlay={overlay} onView={onView} onTap={tap}>
          {info ? <Glass style={{ borderRadius: 12, padding: 10 }}><T t="label">{info.title}</T><T t="caption" soft>{info.line}</T></Glass>
            : far || none ? <Glass style={{ borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}><T t="caption">{far ? 'Outside this watch' : 'No planes in this area.'}</T></Glass> : null}
        </MapLayer>
      </View>
      {moved && <Round icon="scope" label="Recentre" onPress={frameIt} style={{ position: 'absolute', left: 16, bottom: frame.bottom + 12 }} />}
    </View>
  );
}
