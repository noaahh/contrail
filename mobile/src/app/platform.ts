import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { decodeImage } from './decode';

// Where iOS and the browser build differ in reading bytes. iOS: files from the app's bundle, and
// Skia as the only image decoder.
export async function readAsset(module: number): Promise<Uint8Array> {
  const a = await Asset.fromModule(module).downloadAsync();
  return new File(a.localUri!).bytes();
}
export const streamFetch = (url: string, init: any) => expoFetch(url, init);

export async function readTile(url: string, signal: AbortSignal): Promise<{ rgba: Uint8Array; size: number } | null> {
  const res = await expoFetch(url, { signal });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`tile: ${res.status}`);
  return decodeImage(new Uint8Array(await res.arrayBuffer()));
}
