import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import type { ZombieKind } from '../src/config/tuning';
import { unpackMoves } from '../src/zombies/moves';
import { Puppet } from '../src/zombies/puppet';
import { Rig } from '../src/zombies/rig';
import type { ZombieBody, ZombieModel } from '../src/zombies/zombieModel';

const FOLDER = 'public/assets/zombies/';

const file = readFileSync(`${FOLDER}moves.bin`);
export const moves = unpackMoves(JSON.parse(readFileSync(`${FOLDER}moves.json`, 'utf8')), file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);

export function seeded(seed: number): () => number {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

interface GltfNode { name: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }

/** Builds the real skeleton from the model's file, without its skin. */
function skeletonOf(kind: ZombieKind): THREE.Skeleton {
  const data = readFileSync(`${FOLDER}${kind}.glb`);
  const long = data.readUInt32LE(12);
  const gltf = JSON.parse(data.toString('utf8', 20, 20 + long)) as { nodes: GltfNode[]; skins: { joints: number[]; inverseBindMatrices: number }[]; accessors: { bufferView: number; byteOffset?: number }[]; bufferViews: { byteOffset?: number }[] };
  const skin = gltf.skins[0]!;
  const bones = new Map(skin.joints.map((j) => {
    const { name, translation = [0, 0, 0], rotation = [0, 0, 0, 1] } = gltf.nodes[j]!;
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.fromArray(translation);
    bone.quaternion.fromArray(rotation);
    return [j, bone];
  }));
  for (const [j, bone] of bones) for (const c of gltf.nodes[j]!.children ?? []) if (bones.has(c)) bone.add(bones.get(c)!);
  const accessor = gltf.accessors[skin.inverseBindMatrices]!;
  const at = 20 + long + 8 + (gltf.bufferViews[accessor.bufferView]!.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const inverses = skin.joints.map((_, i) => new THREE.Matrix4().fromArray(Array.from({ length: 16 }, (__, n) => data.readFloatLE(at + (i * 16 + n) * 4))));
  return new THREE.Skeleton(skin.joints.map((j) => bones.get(j)!), inverses);
}

/** A zombie that moves like the real one but has no skin, so it needs no graphics card. */
export function puppetOf(kind: ZombieKind, seed: number): Puppet {
  const skeleton = skeletonOf(kind);
  const root = new THREE.Group();
  root.add(skeleton.bones.find((b) => !(b.parent instanceof THREE.Bone))!);
  const bone = (name: string) => skeleton.bones.find((b) => b.name === name)!;
  const heads = skeleton.bones.filter((b) => /^word/.test(b.name)).map((b) => b.name.slice(4)).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const body = {
    root, rig: new Rig(skeleton), outfit: 'a', pieces: new Map(), setDetail: () => {}, shade: () => {}, tear: () => { throw new Error('no parts'); },
    look: { uSeed: { value: 0 }, uBurnCount: { value: 0 }, uGlow: { value: 1 }, uFrost: { value: 0 }, uEaten: { value: 0 }, uCracks: { value: 0 }, uSoaked: { value: 0 }, uAsh: { value: 0 }, uFlash: { value: new THREE.Vector2() }, uBurns: { value: [] }, uBurnSizes: { value: [] } }, spots: [], whereIs: () => {},
    heads: heads.map((end) => ({ head: bone(`head${end}`), jaw: bone(`jaw${end}`), eyes: [], word: bone(`word${end}`) })),
  } as unknown as ZombieBody;
  return new Puppet({ name: kind, take: () => body, giveBack: () => {} } as unknown as ZombieModel, moves, seeded(seed));
}
