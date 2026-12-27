import { Asset } from 'expo-asset';
import { decodeImage } from './decode';

// The browser build, for screenshots only.
export async function readAsset(module: number): Promise<Uint8Array> {
  return new Uint8Array(await (await fetch(Asset.fromModule(module).uri)).arrayBuffer());
}
export const streamFetch = (url: string, init: any) => fetch(url, init);
export async function readTile(url: string, signal: AbortSignal) {
  const res = await fetch(url, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`tile: ${res.status}`);
  return decodeImage(new Uint8Array(await res.arrayBuffer()));
}
