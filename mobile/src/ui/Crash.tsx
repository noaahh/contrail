import { Component, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { AMBER, THEMES } from './theme';

// An error shows as words with a way back, never as an empty screen. It catches what React throws
// and what reaches the global handler (gestures, timers, the UI thread). Plain text on purpose:
// nothing here may fail for the reason the app did.
type State = { error: string | null };
const words = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}\n\n${(e.stack ?? '').split('\n').slice(0, 6).join('\n')}` : String(e));
export class Crash extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(e: unknown): State { return { error: words(e) }; }
  private before: ((e: unknown, fatal?: boolean) => void) | undefined;
  componentDidMount() {
    const g = (globalThis as any).ErrorUtils;
    this.before = g?.getGlobalHandler?.();
    g?.setGlobalHandler?.((e: unknown, fatal?: boolean) => { console.warn('uncaught', e); if (fatal) this.setState({ error: words(e) }); });
  }
  componentWillUnmount() { if (this.before) (globalThis as any).ErrorUtils?.setGlobalHandler?.(this.before); }
  render() {
    const { error } = this.state;
    if (error == null) return this.props.children;
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: THEMES.night.page }}>
        <Text accessibilityRole="header" style={{ color: '#fff', fontSize: 22, fontWeight: '600' }}>Something went wrong</Text>
        <Text selectable style={{ color: '#fff', opacity: 0.75, fontSize: 13, lineHeight: 18, marginTop: 12 }}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => this.setState({ error: null })} style={{ marginTop: 24, minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: AMBER }}>
          <Text style={{ color: '#1B2233', fontSize: 17, fontWeight: '600' }}>Back to sky</Text>
        </Pressable>
      </View>
    );
  }
}
