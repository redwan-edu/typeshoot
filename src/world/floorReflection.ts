import * as THREE from 'three';
import { shared } from './shared';

/** A list of objects that Three.js can walk through as if they were one. */
const gathered = (objects: readonly THREE.Object3D[]): THREE.Object3D =>
  ({ traverse: (visit: (o: THREE.Object3D) => void) => objects.forEach(visit), traverseVisible: () => {} }) as unknown as THREE.Object3D;

/** Draws the station upside down through the floor, so puddles can mirror it. */
export class FloorReflection {
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });

  /** `hidden` lists things that must not show up in the reflection, such as the floor itself. */
  constructor(private readonly hidden: readonly THREE.Object3D[]) {
    shared.uReflection.value = this.target.texture;
  }

  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, viewer: THREE.PerspectiveCamera): void {
    const position = new THREE.Vector3().setFromMatrixPosition(viewer.matrixWorld);
    const turn = new THREE.Matrix4().extractRotation(viewer.matrixWorld);
    const ahead = new THREE.Vector3(0, 0, -1).applyMatrix4(turn);
    const up = new THREE.Vector3(0, 1, 0).applyMatrix4(turn);
    for (const v of [position, ahead, up]) v.y *= -1;

    const { camera } = this;
    camera.position.copy(position);
    camera.up.copy(up);
    camera.lookAt(position.clone().add(ahead));
    camera.far = viewer.far;
    camera.updateMatrixWorld();
    camera.projectionMatrix.copy(viewer.projectionMatrix);
    shared.uReflectionMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    this.clipBelowFloor();

    const visible = this.hidden.map((o) => o.visible);
    for (const o of this.hidden) o.visible = false;
    // The shadows are those of the frame before. Drawing them again for every puddle costs a lot, and nobody can tell.
    const { shadowMap } = renderer;
    shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    shadowMap.autoUpdate = true;
    this.hidden.forEach((o, i) => (o.visible = visible[i]!));
  }

  /** Prepares the shaders of `part` for being mirrored, except for what puddles never show. */
  async compile(renderer: THREE.WebGLRenderer, part: THREE.Object3D, scene: THREE.Scene, viewer: THREE.Camera): Promise<void> {
    const seen = new Map<THREE.Material, THREE.Object3D>();
    const visit = (o: THREE.Object3D) => {
      if (this.hidden.includes(o)) return;
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line || o instanceof THREE.Sprite) for (const material of [o.material].flat()) seen.set(material as THREE.Material, o);
      o.children.forEach(visit);
    };
    visit(part);
    renderer.setRenderTarget(this.target);
    const ready = renderer.compileAsync(gathered([...new Set(seen.values())]), viewer, scene);
    renderer.setRenderTarget(null);
    await ready;
  }

  dispose(): void {
    this.target.dispose();
  }

  /** Moves the near edge of the mirrored view onto the floor, so nothing below it is drawn. */
  private clipBelowFloor(): void {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0).applyMatrix4(this.camera.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = this.camera.projectionMatrix.elements;
    const q = new THREE.Vector4(
      (Math.sign(clip.x) + p[8]!) / p[0]!,
      (Math.sign(clip.y) + p[9]!) / p[5]!,
      -1,
      (1 + p[10]!) / p[14]!,
    );
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x;
    p[6] = clip.y;
    p[10] = clip.z + 1;
    p[14] = clip.w;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }
}
