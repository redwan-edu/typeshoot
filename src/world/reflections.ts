import * as THREE from 'three';

/** Pixels along one side of the photograph, and of each blurrier version of it. */
export const SIZES = [256, 128, 64, 32, 16, 8] as const;
/** The brightest light in the photograph, and how finely the dark parts are told apart. */
const BRIGHTEST = 161;
const FINE = 64;
const STEPS = Math.log2(1 + BRIGHTEST * FINE) / 255;

/** Brightness as a number from 0 to 255. Each step is 4 percent brighter, so lamps and dark corners both fit in. */
export const toByte = (light: number): number => Math.min(255, Math.max(0, Math.round(Math.log2(1 + Math.max(0, light) * FINE) / STEPS)));
export const toLight = (byte: number): number => (2 ** (byte * STEPS) - 1) / FINE;

/** The file is one picture: six sides, two in a row, each with its smaller versions in a column beside it. */
export const SHEET = { width: 768, height: 768 } as const;
export function placeOf(side: number, version: number): { x: number; y: number } {
  const [x, y] = [(side % 2) * 384, Math.floor(side / 2) * 256];
  return version === 0 ? { x, y } : { x: x + 256, y: y + 256 - 2 * SIZES[version]! };
}

/** `sides` holds the red, green, blue and alpha of every version of all six sides. */
export function cubeOf(sides: readonly (readonly Uint16Array[])[]): THREE.Texture {
  const images = sides.map((versions) => ({
    mipmaps: versions.map((data, i) => ({ data, width: SIZES[i]!, height: SIZES[i]! })),
    width: SIZES[0], height: SIZES[0], format: THREE.RGBAFormat,
  }));
  // The only kind of cube texture that comes with its own smaller versions. Its pixels are not compressed.
  const texture = new THREE.CompressedCubeTexture(images as never, THREE.RGBAFormat as never, THREE.HalfFloatType);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  // Tells Three.js that it is blurred already.
  Object.assign(texture, { isPMREMTexture: true });
  texture.needsUpdate = true;
  return texture;
}

/**
 * What metal and glass reflect: a photograph of the station, blurred for rough surfaces. It always looks the same, so
 * it comes from a file. Taking it at the start would need another version of every material in the station.
 */
export async function loadReflections(file: Promise<ArrayBuffer>): Promise<THREE.Texture> {
  const picture = await createImageBitmap(new Blob([await file]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(SHEET.width, SHEET.height).getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(picture, 0, 0);
  picture.close();
  const light = Uint16Array.from({ length: 256 }, (_, byte) => THREE.DataUtils.toHalfFloat(toLight(byte)));
  const opaque = THREE.DataUtils.toHalfFloat(1);
  return cubeOf(
    Array.from({ length: 6 }, (_, side) =>
      SIZES.map((size, version) => {
        const { x, y } = placeOf(side, version);
        const { data } = ctx.getImageData(x, y, size, size);
        const pixels = new Uint16Array(data.length);
        for (let i = 0; i < data.length; i++) pixels[i] = i % 4 === 3 ? opaque : light[data[i]!]!;
        return pixels;
      }),
    ),
  );
}
