import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawn, prepare, type Drawing } from '../src/world/preparing';

/** A graphics card that takes a while for every material. */
function card(takes: number) {
  const programs: { isReady(): boolean }[] = [];
  const known = new Set<string>();
  const state = { most: 0, asked: 0, target: null as unknown };
  const at: unknown[] = [];
  const renderer = {
    info: { programs },
    getRenderTarget: () => state.target,
    setRenderTarget: (to: unknown) => (state.target = to),
    compile(what: THREE.Object3D) {
      at.push(state.target);
      what.traverse((o) => {
        const { uuid } = (o as THREE.Mesh).material as THREE.Material;
        if (known.has(uuid)) return;
        known.add(uuid);
        const ready = performance.now() + takes;
        let done = false;
        programs.push({ isReady: () => (state.asked++, (done ||= performance.now() >= ready)) });
        state.most = Math.max(state.most, programs.filter((p) => (state.asked--, !p.isReady())).length);
      });
    },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, state, programs, at };
}

describe('preparing materials', () => {
  const [camera, scene] = [new THREE.Camera(), new THREE.Scene()];

  it('does a few at a time, and is done when all of them are ready', async () => {
    const { renderer, state, programs } = card(15);
    const shape = new THREE.BufferGeometry();
    const drawings = Array.from({ length: 30 }, (): Drawing => ({ what: new THREE.Mesh(shape, new THREE.MeshBasicMaterial()), camera, scene }));
    const progress: number[] = [];
    await prepare(renderer, drawings, (done) => progress.push(done));
    expect(programs).toHaveLength(30);
    expect(programs.every((p) => p.isReady())).toBe(true);
    expect(state.most).toBeLessThanOrEqual(6);
    expect(progress.at(-1)).toBe(1);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it('draws for the right place, and leaves the renderer as it was', async () => {
    const { renderer, state, at } = card(0);
    const target = new THREE.WebGLRenderTarget(4, 4);
    state.target = 'before';
    await prepare(renderer, [{ what: new THREE.Mesh(), camera, scene, to: target }, { what: new THREE.Mesh(), camera, scene }]);
    expect(at).toEqual([target, null]);
    expect(state.target).toBe('before');
  });

  it('needs only one of each sort, and nothing that is left out', () => {
    const [shape, stone, steel] = [new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
    const root = new THREE.Group();
    for (let i = 0; i < 20; i++) root.add(new THREE.Mesh(shape, stone));
    root.add(new THREE.Mesh(shape, steel), new THREE.InstancedMesh(shape, stone, 3), new THREE.PointLight());
    // The same material in the shade is another sort.
    const shaded = new THREE.Mesh(shape, stone);
    shaded.receiveShadow = true;
    const hidden = new THREE.Group().add(new THREE.Mesh(shape, new THREE.MeshBasicMaterial()));
    root.add(shaded, hidden);
    expect(drawn(root)).toHaveLength(5);
    expect(drawn(root, [hidden])).toHaveLength(4);
  });
});
