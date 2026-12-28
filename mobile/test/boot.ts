// Starts the exported iOS bundle without an iPhone: every native module is a stub, and the ones Expo
// Go does not have are missing as they are there. It gets as far as the first screen's native views,
// so an import that needs a missing module, or a file that throws as it loads, shows here.
//   npx expo export -p ios --no-bytecode --no-minify --output-dir dist-ios && bun test/boot.ts dist-ios
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const dir = process.argv[2] ?? 'dist-ios', file = [...new Bun.Glob('_expo/static/js/ios/*.js').scanSync(dir)][0];
// --widgets: as in a build of one's own, with the module for widgets and Live Activities.
const WIDGETS = process.argv.includes('--widgets'), MISSING = WIDGETS ? /MLRN|DevLauncher|DevMenu|ExpoDev/ : /ExpoWidgets|ExpoUI|MLRN|DevLauncher|DevMenu|ExpoDev/;
const asked = new Set<string>(), errors: string[] = [], logs: string[] = [], views = new Set<string>(), texts = new Set<string>();

// Something that can be called, built, read and awaited without end.
function stub(name: string, own: Record<string, unknown> = {}): any {
  const f: any = function () { return stub(`${name}()`); };
  return new Proxy(f, {
    get(_, k) {
      if (k in own) return own[k as string];
      if (k === 'then' || k === 'toJSON') return undefined;
      if (k === Symbol.iterator) return function* () {};
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === 'prototype') return f.prototype;
      if (typeof k === 'symbol') return undefined;
      return (own[k] = stub(`${name}.${k}`));
    },
    set(_, k, v) { own[k as string] = v; return true; }, has: () => true,
    construct: () => stub(`new ${name}`),
  });
}
const size = { width: 393, height: 852, scale: 3, fontScale: 1 };
const CONSTANTS: Record<string, any> = {
  DeviceInfo: { Dimensions: { window: size, screen: size } },
  PlatformConstants: { osVersion: '26.0', systemName: 'iOS', interfaceIdiom: 'phone', isTesting: false, forceTouchAvailable: false, reactNativeVersion: { major: 0, minor: 88, patch: 2 } },
  RNCSafeAreaContext: { initialWindowMetrics: { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, right: 0, bottom: 34, left: 0 } } },
  SourceCode: { scriptURL: 'file:///main.jsbundle' }, I18nManager: { isRTL: false, doLeftAndRightSwapInRTL: false, localeIdentifier: 'en' },
  StatusBarManager: { HEIGHT: 59, DEFAULT_BACKGROUND_COLOR: 0 }, AppState: { initialAppState: 'active' }, SettingsManager: { settings: {} }, KeyboardObserver: {},
};
const modules = new Map<string, any>();
const turbo = (name: string) => {
  asked.add(name);
  if (MISSING.test(name)) return null;
  if (!modules.has(name)) modules.set(name, stub(name, { getInitialURL: async () => null, getConstants: () => CONSTANTS[name] ?? {}, addListener() {}, removeListeners() {}, installTurboModule: () => true, ...(name === 'NativeMicrotasksCxx' && { queueMicrotask: (f: () => void) => queueMicrotask(f) }) }));
  return modules.get(name);
};
class Emitter { addListener() { return { remove() {} }; } removeListener() {} removeAllListeners() {} emit() {} listenerCount() { return 0; } startObserving() {} stopObserving() {} }
const expoModules = new Map<string, any>(), widget: string[] = [];
// What the phone has kept: nothing at first, then a server, so the sky opens.
const SKY = process.argv.includes('--sky'), ORIGIN = 'https://contrail.invalid';
const kept: Record<string, unknown> = SKY ? {
  settings: { server: ORIGIN, place: 'home', follow: true },
  [`config|${ORIGIN}`]: { location: { lat: 46.5, lon: 7.5, alt: null, eyeHeightM: 11 }, radiusNm: 60, nearHomeNm: 15, blocked: [], elevation: null, airports: [], map: null },
} : {};
const rowOf = (params: any) => { const key = Object.values(params ?? {}).find((v) => typeof v === 'string' && v in kept) as string | undefined; return key ? [JSON.stringify(kept[key])] : null; };
const EXPO: Record<string, any> = {
  ExpoFontLoader: { getLoadedFonts: () => [], loadAsync: async () => {}, addListener: () => ({ remove() {} }) },
  ExpoWidgets: {
    Widget: class { constructor(name: string, layout: unknown) { widget.push(`${name}: ${typeof layout}`); } updateTimeline(e: any[]) { widget.push(e.map((x) => x.props.title).join(', ')); } },
    LiveActivityFactory: class { constructor(name: string, layout: unknown) { widget.push(`${name}: ${typeof layout}`); } getInstances() { return []; } },
  },
  ExpoAsset: { downloadAsync: async (u: string) => u },
  ExponentConstants: { manifest: null, executionEnvironment: 'storeClient', statusBarHeight: 59, systemFonts: [], getWebViewUserAgentAsync: async () => '' },
  ExpoSQLite: { NativeDatabase: class { initSync() {} execSync() {} prepareSync() {} closeSync() {} }, NativeStatement: class { runSync(_: any, p: any) { return { changes: 0, lastInsertRowId: 0, firstRowValues: rowOf(p) ?? [] }; } getColumnNamesSync() { return ['value']; } finalizeSync() {} resetSync() {} stepSync() { return null; } getAllSync() { return []; } }, defaultDatabaseDirectory: '/tmp' },
};
const expoNative = new Proxy({}, { get(_, k) {
  const name = String(k);
  asked.add(name);
  if (MISSING.test(name)) return undefined;
  if (!expoModules.has(name)) expoModules.set(name, stub(name, { addListener: () => ({ remove() {} }), removeListeners() {}, ...EXPO[name] }));
  return expoModules.get(name);
}, has: (_, k) => !MISSING.test(String(k)) });

const node = (t: number, viewName: string, root: unknown, props: any) => { views.add(viewName); if (viewName === 'RCTRawText') texts.add(props.text); return { t, viewName, props, children: [] as unknown[] }; };
const fabric = {
  createNode: node, cloneNode: (n: any) => ({ ...n }), cloneNodeWithNewChildren: (n: any) => ({ ...n, children: [] }), cloneNodeWithNewProps: (n: any, p: any) => ({ ...n, props: { ...n.props, ...p } }),
  cloneNodeWithNewChildrenAndProps: (n: any, p: any) => ({ ...n, children: [], props: { ...n.props, ...p } }), createChildSet: () => [], appendChild: (a: any, b: any) => { a.children.push(b); return a; }, appendChildToSet: (s: any[], c: any) => { s.push(c); },
  completeRoot() {}, registerEventHandler() {}, getRelativeLayoutMetrics() {}, getBoundingClientRect: () => [0, 0, 393, 852], measure() {}, measureInWindow() {}, measureLayout() {}, setNativeProps() {}, configureNextLayoutAnimation() {}, sendAccessibilityEvent() {},
  unstable_getCurrentEventPriority: () => 32, unstable_DefaultEventPriority: 32, unstable_DiscreteEventPriority: 2, unstable_ContinuousEventPriority: 8, unstable_IdleEventPriority: 536870912,
};
const sandbox: any = {
  console: Object.fromEntries(['log', 'info', 'debug', 'trace', 'group', 'groupEnd', 'groupCollapsed'].map((k) => [k, () => {}]).concat((['warn', 'error'] as const).map((k) => [k, (...a: any[]) => { (k === 'error' ? errors : logs).push(a.map((x) => x?.stack ?? String(x)).join(' ').slice(0, 900)); }]))),
  btoa, atob, setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, queueMicrotask, performance, TextEncoder, TextDecoder, structuredClone,
  RN$Bridgeless: true, __fbBatchedBridgeConfig: { remoteModuleConfig: [] }, RN$TurboInterop: false, RN$UIManagerInterop: false, __turboModuleProxy: turbo,
  nativeFabricUIManager: fabric, nativePerformanceNow: () => performance.now(), nativeLoggingHook() {},
  nativeRuntimeScheduler: { unstable_scheduleCallback: (_: number, f: any) => { const t = { f }; setTimeout(() => t.f?.(false), 0); return t; }, unstable_cancelCallback: (t: any) => { t.f = null; }, unstable_shouldYield: () => false, unstable_requestPaint() {}, unstable_now: () => performance.now(), unstable_getCurrentPriorityLevel: () => 3, unstable_UserBlockingPriority: 2, unstable_NormalPriority: 3, unstable_ImmediatePriority: 1, unstable_LowPriority: 4, unstable_IdlePriority: 5 },
  expo: { modules: expoNative, EventEmitter: Emitter, NativeModule: Emitter, SharedObject: Emitter, SharedRef: Emitter, uuidv4: () => crypto.randomUUID(), uuidv5: () => crypto.randomUUID(), getViewConfig: () => ({ validAttributes: {}, directEventTypes: {} }), installModules() {} },
  __workletsModuleProxy: stub('worklets'), __reanimatedModuleProxy: stub('reanimated'), SkiaViewApi: stub('SkiaViewApi'), SkiaApi: stub('SkiaApi'), _WORKLET: false,
  HermesInternal: undefined,
};
sandbox.RN$handleException = (e: any) => { errors.push(String(e?.stack ?? e).slice(0, 1500)); return true; };
sandbox.RN$registerCallableModule = (name: string, make: () => unknown) => { (sandbox.callable ??= {})[name] = make; };
sandbox.global = sandbox.globalThis = sandbox.window = sandbox.self = sandbox;
sandbox.requestAnimationFrame = (f: any) => setTimeout(() => f(performance.now()), 16); sandbox.cancelAnimationFrame = clearTimeout;
process.on('unhandledRejection', (e: any) => errors.push(`rejected: ${e?.stack ?? e}`.slice(0, 900)));
process.on('uncaughtException', (e: any) => errors.push(`thrown: ${e?.stack ?? e}`.slice(0, 900)));
try {
  vm.runInNewContext(readFileSync(join(dir, file), 'utf8'), sandbox, { filename: 'main.jsbundle' });
  const app = sandbox.callable?.AppRegistry?.();
  app.runApplication('main', { rootTag: 1, initialProps: {}, fabric: true });
} catch (e: any) { errors.push(`start: ${e?.stack ?? e}`.slice(0, 1200)); }
await Bun.sleep(2500);
console.log(`native views: ${[...views].join(', ')}\ntext: ${[...texts].join(' | ')}`);
console.log(`missing and asked for: ${[...asked].filter((n) => MISSING.test(n)).join(', ') || 'none'}`);
if (process.env.VERBOSE) console.log('modules:', [...asked].join(', '), '\nwarnings:', logs.join('\n'));
// react-navigation asks whether a masked view is there, and does without.
const bad = errors.filter((e) => !e.includes('RNCMaskedView'));
if (WIDGETS) { console.log(`widgets: ${widget.join(' | ')}`); if (!widget.includes('NextPass: string') || !widget.includes('FindPlane: string') || (!SKY && !widget.includes('Connect Contrail'))) bad.push('the widgets did not get their layouts'); }
if (bad.length) { console.error(bad.slice(0, 6).join('\n---\n')); process.exit(1); }
if (!texts.has(SKY ? 'Sky timeline' : 'Contrail')) { console.error('the first screen did not appear'); process.exit(1); }
console.log('started');
process.exit(0);
