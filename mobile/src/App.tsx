import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { SpaceGrotesk_600SemiBold } from '@expo-google-fonts/space-grotesk/600SemiBold';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useFonts } from 'expo-font';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { StatusBar, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { createApi } from '@core/api.js';
import { phaseOf } from '@core/theme.js';
import { openSession, SessionContext, useEngine, type Session } from './state/session';
import { settings, useSettings } from './state/settings';
import type { Phase } from './engine/heavens';
import { readConfig, type Config } from './lib/server';
import { layouts } from './surfaces';
import { unconfigured } from './surfaces/surfaces';
import { partition, storage } from './lib/storage';
import { Connect } from './screens/Connect';
import { Logbook } from './screens/Logbook';
import { Place } from './screens/Place';
import { Point } from './screens/Point';
import { SeenHere } from './screens/SeenHere';
import { SettingsScreen } from './screens/Settings';
import { sheetOptions } from './screens/SheetScreen';
import { SkyScreen, type Routes } from './screens/Sky';
import { Crash } from './ui/Crash';
import { ThemeContext, THEMES } from './ui/theme';

const Stack = createNativeStackNavigator<Routes>();
const cached = (origin: string): Config | null => { try { return readConfig(JSON.parse(storage.get(partition(origin, 'config')) ?? 'null')); } catch { return null; } };
const keep = (origin: string, c: Config) => { try { storage.set(partition(origin, 'config'), JSON.stringify(c)); } catch (e) { console.warn('config not saved', e); } };

export function App() {
  const [fonts, fontError] = useFonts({ Inter_400Regular, Inter_600SemiBold, SpaceGrotesk_600SemiBold });
  const { server } = useSettings(), [session, setSession] = useState<Session | null>(null), current = useRef<Session | null>(null), turn = useRef(0);
  const open = useCallback(async (origin: string, config: Config) => {
    const mine = ++turn.current, next = await openSession(origin, config);
    if (mine !== turn.current) { next.close(); return; }
    current.current?.close();
    current.current = next;
    setSession(next);
  }, []);
  const connect = useCallback((origin: string, config: Config) => { keep(origin, config); settings.set({ server: origin }); void open(origin, config); }, [open]);
  useEffect(() => { if (!server) unconfigured(layouts()); }, [server]);
  // The last configuration opens the sky at once, also without a connection; what the server says
  // now replaces it if it changed.
  useEffect(() => {
    if (!server || current.current?.origin === server) return;
    const had = cached(server);
    if (had) void open(server, had);
    let on = true, timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      try {
        const now = readConfig(await createApi(server).readConfig());
        if (!on || !now || settings.get().server !== server) return;
        keep(server, now);
        if (JSON.stringify(now) !== JSON.stringify(had)) void open(server, now);
      } catch { if (on) timer = setTimeout(ask, 15000); }
    };
    void ask();
    return () => { on = false; clearTimeout(timer); };
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: THEMES.night.page }}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <StatusBar barStyle="light-content" />
        <Crash>
        {!fonts && !fontError ? null : !server ? <Connect onDone={connect} /> : !session ? <View /> : (
          <SessionContext.Provider value={session} key={session.origin}>
            <Themed>
              <NavigationContainer theme={{ ...DarkTheme, colors: { ...DarkTheme.colors, background: 'transparent' } }}>
                <Stack.Navigator screenOptions={{ headerShown: false }}>
                  <Stack.Screen name="Sky" component={SkyScreen} />
                  <Stack.Screen name="Place" component={Place} options={sheetOptions} />
                  <Stack.Screen name="Point" component={Point} options={sheetOptions} />
                  <Stack.Screen name="Logbook" component={Logbook} options={{ presentation: 'modal' }} />
                  <Stack.Screen name="SeenHere" component={SeenHere} options={{ presentation: 'fullScreenModal' }} />
                  <Stack.Screen name="Settings" options={{ presentation: 'modal' }}>{() => <SettingsScreen onServer={connect} />}</Stack.Screen>
                </Stack.Navigator>
              </NavigationContainer>
            </Themed>
          </SessionContext.Provider>
        )}
        </Crash>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
// The hour where you stand sets the colours of everything.
function Themed({ children }: { children: ReactNode }) {
  return <ThemeContext.Provider value={THEMES[phaseOf(useEngine().sunAlt) as Phase]}>{children}</ThemeContext.Provider>;
}
