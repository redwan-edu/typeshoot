import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { readFile } from '../data/files';

export const ASSETS = `${import.meta.env.BASE_URL}assets/`;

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
    // It would give up at the first broken connection.
    Object.assign(this.draco, { _loadLibrary: (url: string, type: string) => readFile<unknown>(url, (answer) => (type === 'text' ? answer.text() : answer.arrayBuffer())) });
    this.textures = new Textures(loadPicture ?? pictureLoader(this.manager, lean), Math.min(lean ? 2 : 8, sharpness));
  }

  readonly json = <T>(file: string): Promise<T> => readFile(ASSETS + file, (answer) => answer.json() as Promise<T>);

  readonly binary = (file: string): Promise<ArrayBuffer> => readFile(ASSETS + file, (answer) => answer.arrayBuffer());

  readonly model = async (file: string): Promise<GLTF> => {
    this.manager.itemStart(file);
    try {
      return await this.models.parseAsync(await this.binary(file), ASSETS + file.slice(0, file.lastIndexOf('/') + 1));
    } finally {
      this.manager.itemEnd(file);
    }
  };

  dispose(): void {
    this.draco.dispose();
  }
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

/**
 * Unpacks pictures in the background, several at a time. The usual loader leaves that to the moment they go to the
 * graphics card, one after the other, and everything else has to wait for it.
 */
function pictureLoader(manager: THREE.LoadingManager, lean: boolean): LoadPicture {
  return async (url, isColour, sharpness) => {
    manager.itemStart(url);
    try {
      const picture = await unpack(await readFile(url, (answer) => answer.blob()), lean);
      const texture = new THREE.Texture(picture);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.flipY = false;
      texture.anisotropy = sharpness;
      if (isColour) texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      // The graphics card has its own copy then.
      texture.onUpdate = () => picture.close();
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
