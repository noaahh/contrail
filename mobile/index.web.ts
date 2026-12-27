import { registerRootComponent } from 'expo';
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

// The browser build is only for screenshots (README.md): Skia arrives as WebAssembly first.
LoadSkiaWeb({ locateFile: (file: string) => `/${file}` }).then(async () => registerRootComponent((await import('./src/App')).App));
