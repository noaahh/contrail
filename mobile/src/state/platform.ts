import { Asset } from 'expo-asset';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { NetworkStateType, type NetworkState } from 'expo-network';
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

// Photos of planes, in the cache folder: iOS clears it when it needs the room.
const photoFile = async (url: string) => {
  const dir = new Directory(Paths.cache, 'photos');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return new File(dir, `${await digestStringAsync(CryptoDigestAlgorithm.SHA256, url)}.jpg`);
};
const PHOTO_BYTES = 12e6;
export const photoStore = {
  async cached(url: string) { const f = await photoFile(url); return f.exists && f.size ? f.uri : null; },
  async download(url: string, signal: AbortSignal) {
    const res = await expoFetch(url, { signal });
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/') || Number(res.headers.get('content-length') ?? 0) > PHOTO_BYTES) throw new Error(`photo: ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer()), f = await photoFile(url);
    if (signal.aborted || !bytes.length || bytes.length > PHOTO_BYTES) throw new Error('photo: not kept');
    f.write(bytes);
    return f.uri;
  },
  discard(url: string) { photoFile(url).then((f) => { if (f.exists) f.delete(); }).catch(() => {}); },
};
// iOS says "unknown" behind some VPNs, and then it may well be cellular: that waits to be asked.
export const freely = (n: NetworkState) => n.type === NetworkStateType.WIFI || n.type === NetworkStateType.ETHERNET;
