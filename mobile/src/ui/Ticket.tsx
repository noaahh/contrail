import { StyleSheet, View } from 'react-native';
import type { Phase } from '../engine/heavens';
import type { Seen } from '../lib/sessions';
import { Icon, T } from './kit';
import { AMBER, useTheme } from './theme';
import { useMeasures } from './TimeRow';

// One sighting as the stub of a ticket, printed in the light it flew in: the route large, the time on
// the part to tear off. Dark enough for white words from edge to edge at any hour.
const PAPER: Record<Phase, string> = {
  day: 'linear-gradient(115deg, #163a5e, #2a6a98)', golden: 'linear-gradient(115deg, #3b2f52, #8c5058)', dusk: 'linear-gradient(115deg, #232b55, #66507d)', night: 'linear-gradient(115deg, #141d3b, #2c3a62)',
};
const WHITE = '#ffffff', DIMMER = '#ffffffcc', FAINT = '#ffffff59';
export function Ticket({ seen: s, marked }: { seen: Seen; marked?: boolean }) {
  const c = useTheme(), { stacked, scale } = useMeasures(), note = [s.first && `First ${s.first}`, s.waiting && 'Waiting to sync'].filter(Boolean).join(' · ');
  const time = <T t="row" style={{ color: WHITE, fontVariant: ['tabular-nums'] }}>{s.time}</T>;
  const end = (e: NonNullable<Seen['from']>, right?: boolean) => <T t="caption" style={{ flex: 1, color: DIMMER, textAlign: right ? 'right' : 'left' }}>{e.city ?? ''}</T>;
  return (
    <View style={[styles.ticket, { backgroundImage: PAPER[s.phase] }, marked && { borderColor: AMBER }]}>
      <View style={styles.main}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}><T t="label" style={{ flex: 1, color: WHITE }}>{s.name}</T>{stacked && time}</View>
        {s.from && s.to ? (
          <>
            <View style={styles.route}>
              <T style={styles.code}>{s.from.code}</T>
              <View style={styles.way}><View style={styles.leg} /><Icon name="airplane" size={18} color={AMBER} style={WEB_TURN} /><View style={styles.leg} /></View>
              <T style={styles.code}>{s.to.code}</T>
            </View>
            <View style={{ flexDirection: 'row', gap: 12 }}>{end(s.from)}{end(s.to, true)}</View>
          </>
        ) : !!s.big && <T style={[styles.code, { marginTop: 6 }]}>{s.big}</T>}
        {!!s.detail && <T t="caption" style={{ marginTop: 8, color: DIMMER }}>{s.detail}</T>}
        {!!note && <T t="caption" amber style={{ marginTop: 4, fontFamily: 'Inter_600SemiBold' }}>{note}</T>}
      </View>
      {!stacked && (
        <View style={[styles.stub, { width: 78 * Math.max(1, scale) }]}>
          <View style={styles.tear} />
          {time}
          {/* The two holes where it tears. */}
          <View style={[styles.hole, { top: -9, backgroundColor: c.sheet }]} /><View style={[styles.hole, { bottom: -9, backgroundColor: c.sheet }]} />
        </View>
      )}
    </View>
  );
}
// Google's plane, in the browser pictures only, points up; Apple's to the right.
const WEB_TURN = process.env.EXPO_OS === 'web' ? { transform: [{ rotate: '90deg' }] } : undefined;
const styles = StyleSheet.create({
  ticket: { flexDirection: 'row', borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderColor: '#ffffff1f', overflow: 'hidden' },
  main: { flex: 1, paddingHorizontal: 14, paddingVertical: 12 },
  route: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  code: { fontFamily: 'SpaceGrotesk_600SemiBold', fontSize: 27, lineHeight: 34, color: WHITE },
  way: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  leg: { flex: 1, height: 1, backgroundColor: FAINT },
  stub: { alignItems: 'center', justifyContent: 'center' },
  tear: { position: 'absolute', left: 0, top: 12, bottom: 12, borderLeftWidth: 1, borderStyle: 'dashed', borderColor: FAINT },
  hole: { position: 'absolute', left: -8, width: 16, height: 16, borderRadius: 8 },
});
