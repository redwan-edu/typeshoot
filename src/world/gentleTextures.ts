import * as THREE from 'three';
import { unpack } from './assets';

/** Milliseconds of work in one frame. */
const PER_FRAME = 2.5;
/** Pixels sent to the graphics card at a time. */
const STRIP = 4096 * 96;

export const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Loads pictures while the game runs. They are unpacked in the background and go to the graphics card in thin strips,
 * a few per frame. Loaded the usual way, one large picture would stop the game for a tenth of a second.
 */
export function gentleLoader(renderer: THREE.WebGLRenderer, lean: boolean): (url: string, isColour: boolean, sharpness: number) => Promise<THREE.Texture> {
  // One picture at a time, or their work would add up within a frame.
  let last: Promise<unknown> = Promise.resolve();
  return async (url, isColour, sharpness) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url}`);
    const picture = await unpack(await response.blob(), lean);
    const done = last.then(() => send(renderer, picture, isColour, sharpness));
    last = done.catch(() => {});
    return done;
  };
}

async function send(renderer: THREE.WebGLRenderer, picture: ImageBitmap, isColour: boolean, sharpness: number): Promise<THREE.Texture> {
  const { width, height } = picture;
  await nextFrame();
  // Room for the picture and its smaller versions, without contents.
  const texture = new THREE.DataTexture(null, width, height);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = sharpness;
  if (isColour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.unpackAlignment = 4;
  texture.source.dataReady = false;
  texture.needsUpdate = true;
  renderer.initTexture(texture);

  const whole = new THREE.Texture(picture);
  const rows = Math.max(1, Math.floor(STRIP / width));
  const part = new THREE.Box2();
  const to = new THREE.Vector2();
  texture.generateMipmaps = false;
  let started = performance.now();
  for (let y = 0; y < height; y += rows) {
    if (performance.now() - started > PER_FRAME) {
      await nextFrame();
      started = performance.now();
    }
    part.min.set(0, y);
    part.max.set(width, Math.min(height, y + rows));
    renderer.copyTextureToTexture(whole, texture, part, to.set(0, y));
  }
  await nextFrame();
  // The smaller versions are made once, after the last strip.
  texture.generateMipmaps = true;
  part.min.set(0, height - 1);
  part.max.set(width, height);
  renderer.copyTextureToTexture(whole, texture, part, to.set(0, height - 1));
  picture.close();
  return texture;
}
