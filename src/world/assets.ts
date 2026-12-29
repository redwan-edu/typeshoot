import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const ASSETS = `${import.meta.env.BASE_URL}assets/`;

async function get(file: string): Promise<Response> {
  const response = await fetch(ASSETS + file);
  if (!response.ok) throw new Error(`Could not load ${file}`);
  return response;
}

/** Gets one picture ready to use. */
type LoadPicture = (url: string, isColour: boolean, sharpness: number) => Promise<THREE.Texture>;

/** Loads files, and reports how far along it is. */
export class Assets {
  readonly textures: Textures;
  private readonly manager = new THREE.LoadingManager();
  private readonly draco = new DRACOLoader(this.manager);
  private readonly models = new GLTFLoader(this.manager).setDRACOLoader(this.draco);

  /** Without `loadPicture`, pictures go to the graphics card when they are first drawn. `lean` halves their size, for computers with little graphics memory. */
  constructor(sharpness: number, onProgress: (done: number) => void, lean = false, loadPicture?: LoadPicture) {
    this.manager.onProgress = (_url, loaded, total) => onProgress(loaded / total);
    this.textures = new Textures(loadPicture ?? (lean ? leanLoader(this.manager) : usualLoader(this.manager)), Math.min(lean ? 2 : 8, sharpness));
  }

  readonly json = async <T>(file: string): Promise<T> => (await get(file)).json() as Promise<T>;

  readonly binary = async (file: string): Promise<ArrayBuffer> => (await get(file)).arrayBuffer();

  readonly model = (file: string): Promise<GLTF> => this.models.loadAsync(ASSETS + file);

  dispose(): void {
    this.draco.dispose();
  }
}

function usualLoader(manager: THREE.LoadingManager): LoadPicture {
  const loader = new THREE.TextureLoader(manager);
  return async (url, isColour, sharpness) => {
    const texture = await loader.loadAsync(url);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.flipY = false;
    texture.anisotropy = sharpness;
    if (isColour) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
}

/** Unpacks a picture, at half its size if it is `lean`. Small pictures stay as they are. */
export async function unpack(file: Blob, lean: boolean): Promise<ImageBitmap> {
  const as = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;
  const whole = await createImageBitmap(file, as);
  if (!lean || whole.width < 1024) return whole;
  const half = await createImageBitmap(whole, { ...as, resizeWidth: whole.width / 2, resizeHeight: whole.height / 2, resizeQuality: 'high' });
  whole.close();
  return half;
}

function leanLoader(manager: THREE.LoadingManager): LoadPicture {
  return async (url, isColour, sharpness) => {
    manager.itemStart(url);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load ${url}`);
      const texture = new THREE.Texture(await unpack(await response.blob(), true));
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.flipY = false;
      texture.anisotropy = sharpness;
      if (isColour) texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      return texture;
    } finally {
      manager.itemEnd(url);
    }
  };
}

/** Loads each texture once. */
export class Textures {
  private readonly loaded = new Map<string, Promise<THREE.Texture>>();

  constructor(private readonly load: LoadPicture, private readonly sharpness: number) {}

  /** `file` is relative to assets/textures. */
  get(file: string, isColour: boolean): Promise<THREE.Texture> {
    let texture = this.loaded.get(file);
    if (!texture) {
      texture = this.load(`${ASSETS}textures/${file}`, isColour, this.sharpness);
      this.loaded.set(file, texture);
    }
    return texture;
  }
}
