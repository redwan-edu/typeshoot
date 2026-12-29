import * as THREE from 'three';

/**
 * How many materials the computer prepares at the same time. All at once would fill every core of the processor, and
 * then nothing else gets a turn: not the loading screen, and not the rest of the computer.
 */
const AT_ONCE = Math.min(6, Math.max(2, Math.round((globalThis.navigator?.hardwareConcurrency ?? 4) / 3)));
/** Milliseconds of work before others get a turn. */
const TURN = 8;

/** Something to draw later on. Its materials depend on the lights in the `scene`, and on where it is drawn `to`. */
export interface Drawing {
  readonly what: THREE.Object3D;
  readonly camera: THREE.Camera;
  readonly scene: THREE.Scene;
  /** Null is the screen. */
  readonly to?: THREE.WebGLRenderTarget | null;
}

type Program = { isReady(): boolean };

/** Shows Three.js one thing without all that hangs on it. */
const alone = (object: THREE.Object3D): THREE.Object3D =>
  ({ traverse: (visit: (o: THREE.Object3D) => void) => visit(object), traverseVisible: () => {} }) as unknown as THREE.Object3D;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What the graphics card has to know about a thing besides its material. Things with the same answer are drawn the same way. */
function sort(o: THREE.Object3D & { material?: unknown; geometry?: THREE.BufferGeometry }): string {
  const { material, geometry } = o;
  const materials = [material].flat().map((m) => (m as THREE.Material).uuid);
  const { instanceColor = null } = o as Partial<THREE.InstancedMesh>;
  const { attributes = {}, morphAttributes = {} } = geometry ?? {};
  return [o.type, o instanceof THREE.InstancedMesh, instanceColor !== null, o.receiveShadow, ...materials, ...Object.keys(attributes).sort(), ...Object.keys(morphAttributes)].join();
}

/** Everything in `root` that is drawn. */
export function drawables(root: THREE.Object3D, leaveOut: readonly THREE.Object3D[] = []): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  const visit = (o: THREE.Object3D) => {
    if (leaveOut.includes(o)) return;
    if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line || o instanceof THREE.Sprite) found.push(o);
    o.children.forEach(visit);
  };
  visit(root);
  return found;
}

/** One of every sort of thing in `root` that is drawn. The others need nothing more. */
export function drawn(root: THREE.Object3D, leaveOut: readonly THREE.Object3D[] = []): THREE.Object3D[] {
  return [...new Map(drawables(root, leaveOut).map((o) => [sort(o), o])).values()];
}

/** All pictures that these things wear. */
function pictures(things: readonly THREE.Object3D[]): Set<THREE.Texture> {
  const found = new Set<THREE.Texture>();
  for (const thing of things) {
    for (const material of [(thing as THREE.Mesh).material].flat()) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture && !value.isRenderTargetTexture && value.image) found.add(value);
      }
    }
  }
  return found;
}

/** Sends the pictures of these things to the graphics card, one after the other, so that others get a turn in between. */
export async function sendPictures(renderer: THREE.WebGLRenderer, things: readonly THREE.Object3D[], more: readonly THREE.Texture[] = [], rest = () => pause(0)): Promise<void> {
  for (const picture of new Set([...pictures(things), ...more])) {
    renderer.initTexture(picture);
    await rest();
  }
}

/** The layer of things that are drawn where nobody sees them. */
const BACKSTAGE = 5;

/** Keeps these out of the picture for now, whether they are meant to be visible or not. */
export function keepBack(things: readonly THREE.Object3D[]): void {
  for (const thing of things) thing.layers.disableAll();
}

/**
 * Draws these for the first time, in a corner of one pixel that the next picture covers. The first time takes long,
 * because the graphics card gets their shapes and pictures only now. After that they may appear in the picture.
 */
export function rehearse(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, things: readonly THREE.Object3D[]): void {
  const changed = new Map<THREE.Object3D, { visible: boolean; frustumCulled: boolean }>();
  const change = (o: THREE.Object3D) => changed.has(o) || changed.set(o, { visible: o.visible, frustumCulled: o.frustumCulled });
  const empty: THREE.InstancedMesh[] = [];
  for (const thing of things) {
    for (let o: THREE.Object3D | null = thing; o; o = o.parent) {
      change(o);
      o.visible = true;
    }
    thing.frustumCulled = false;
    thing.layers.set(BACKSTAGE);
    // Cartridges and the like: there are none yet, so without this nothing would be drawn.
    if (thing instanceof THREE.InstancedMesh && thing.count === 0) empty.push(thing);
  }
  for (const mesh of empty) mesh.count = 1;
  scene.traverse((o) => o instanceof THREE.Light && o.layers.enable(BACKSTAGE));
  const seen = camera.layers.mask;
  camera.layers.set(BACKSTAGE);
  renderer.setScissor(0, 0, 1, 1);
  renderer.setScissorTest(true);
  renderer.render(scene, camera);
  renderer.setScissorTest(false);
  camera.layers.mask = seen;
  for (const mesh of empty) mesh.count = 0;
  for (const [o, { visible, frustumCulled }] of changed) Object.assign(o, { visible, frustumCulled });
  for (const thing of things) thing.layers.set(0);
}

/**
 * Gets the graphics card ready for drawing all of this, in the background. Drawing it straight away would stop everything
 * until it is. `pretend` changes the scene to how it will look when this is drawn, and returns what takes that back.
 */
export async function prepare(renderer: THREE.WebGLRenderer, drawings: readonly Drawing[], onProgress: (done: number) => void = () => {}, pretend: () => () => void = () => () => {}): Promise<void> {
  // Asking the graphics card how far it is takes time too. So it is asked now and then, and only about what is not ready yet.
  let known = 0;
  let making: Program[] = [];
  const started = () => {
    const programs = renderer.info.programs as unknown as Program[];
    if (programs.length > known) making.push(...programs.slice(known));
    known = programs.length;
    return making.length;
  };
  const wait = async (until: number) => {
    do {
      await pause(12);
      making = making.filter((program) => !program.isReady());
    } while (making.length > until);
  };
  let since = performance.now();
  for (const [i, { what, camera, scene, to = null }] of drawings.entries()) {
    if (performance.now() - since > TURN || started() >= AT_ONCE) {
      await wait(AT_ONCE - 1);
      onProgress(i / drawings.length);
      since = performance.now();
    }
    const before = renderer.getRenderTarget();
    const back = pretend();
    renderer.setRenderTarget(to);
    renderer.compile(alone(what), camera, scene);
    renderer.setRenderTarget(before);
    back();
  }
  started();
  await wait(0);
  onProgress(1);
}
