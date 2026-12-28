import { registerRootComponent } from 'expo';
import { Dimensions } from 'react-native';
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

// The browser build is only for screenshots (README.md): Skia arrives as WebAssembly first, and
// test/shots.ts can ask for larger text, which a browser does not report.
const scale = (globalThis as any).__fontScale, get = Dimensions.get;
if (scale) Dimensions.get = (d) => ({ ...get.call(Dimensions, d), fontScale: scale });
LoadSkiaWeb({ locateFile: (file: string) => `/${file}` }).then(async () => registerRootComponent((await import('./src/App')).App));
