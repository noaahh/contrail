import { createWorkletRuntime, runOnRuntimeAsync, type WorkletRuntime } from 'react-native-worklets';

// One thread for work that takes longer than a frame: the horizon and the colours of the sky.
let runtime: WorkletRuntime | null = null;
export function inBackground<A extends unknown[], R>(fn: (...args: A) => R, ...args: A): Promise<R> {
  runtime ??= createWorkletRuntime({ name: 'contrail' });
  return runOnRuntimeAsync(runtime, fn, ...args) as Promise<R>;
}
