import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';

// An elevation tile as the exact bytes in its image: they are heights, not colours, so no colour
// space may be named anywhere (Skia then converts nothing).
export function decodeImage(bytes: Uint8Array): { rgba: Uint8Array; size: number } {
  const data = Skia.Data.fromBytes(bytes), image = Skia.Image.MakeImageFromEncoded(data);
  if (!image) throw new Error('tile: not an image');
  const size = image.width();
  const px = image.readPixels(0, 0, { width: size, height: image.height(), colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  image.dispose?.(); data.dispose?.();
  if (!px) throw new Error('tile: no pixels');
  return { rgba: px as Uint8Array, size };
}
