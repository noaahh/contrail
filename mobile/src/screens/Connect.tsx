import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkServer, type Config } from '../lib/server';
import { NightSky } from '../ui/NightSky';
import { Btn, Icon, T, TYPE } from '../ui/kit';
import { AMBER, useTheme } from '../ui/theme';

const WHY = {
  address: 'Enter an HTTPS address.',
  unreachable: 'Can’t reach Contrail. Check your tailnet and the address.',
  unsupported: 'This server doesn’t support the iPhone app.',
};
export function Connect({ start = '', action = 'Connect', onDone, onCancel, note }: { start?: string; action?: string; onDone: (origin: string, config: Config) => void; onCancel?: () => void; note?: string }) {
  const c = useTheme(), inset = useSafeAreaInsets();
  const [text, setText] = useState(start), [busy, setBusy] = useState(false), [why, setWhy] = useState<keyof typeof WHY | null>(null);
  async function go() {
    if (busy || !text.trim()) return;
    setBusy(true); setWhy(null);
    const r = await checkServer(text);
    setBusy(false);
    if (r.ok) onDone(r.origin, r.config); else setWhy(r.why);
  }
  return (
    <View style={{ flex: 1, backgroundColor: c.page }}>
      <NightSky />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: inset.top + 64, paddingHorizontal: 24, paddingBottom: inset.bottom + 24 }}>
          <Icon name="airplane" size={32} color={AMBER} />
          <T t="display" accessibilityRole="header" style={{ marginTop: 20 }}>Contrail</T>
          <T soft style={{ marginTop: 8 }}>See the sky where you stand.</T>
          <T t="support" style={{ marginTop: 32 }}>Server address</T>
          <TextInput value={text} onChangeText={(v) => { setText(v); setWhy(null); }} onSubmitEditing={go} editable={!busy} accessibilityLabel="Server address"
            placeholder="https://contrail.example.ts.net" placeholderTextColor={c.soft} keyboardType="url" textContentType="URL" autoCapitalize="none" autoCorrect={false} spellCheck={false} returnKeyType="go" clearButtonMode="while-editing"
            style={[TYPE.body, styles.field, { color: c.ink, borderColor: c.line, backgroundColor: c.fill }]} />
          <T t="support" soft={!why} accessibilityLiveRegion="polite" style={{ marginTop: 8 }}>{why ? WHY[why] : note ?? 'Connect to your tailnet first. Your server supplies the planes.'}</T>
          <Btn primary title={busy ? 'Connecting…' : why && why !== 'address' ? 'Try again' : action} busy={busy} disabled={!text.trim()} onPress={go} style={{ marginTop: 24 }} />
          {onCancel && <Btn title="Cancel" onPress={onCancel} style={{ marginTop: 10 }} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}
const styles = StyleSheet.create({ field: { height: 52, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, marginTop: 8, lineHeight: undefined } });
