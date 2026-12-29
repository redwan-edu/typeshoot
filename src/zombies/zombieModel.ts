import * as THREE from 'three';
import type { Assets } from '../world/assets';
import type { LightProbes } from '../world/lightProbes';
import { findHitSpots, type HitSpot } from './hitSpots';
import { Rig } from './rig';
import { makeZombieMaterial, type ZombieLook, type ZombieShape, type ZombieTextures } from './zombieMaterial';
import { ZOMBIE_TYPES, type ZombieType, type ZombieTypeName } from './zombieTypes';

/** Bones the game moves itself, on top of the animation. Every zombie has one head, except The Hive with ten. */
export interface ZombieHead {
  readonly head: THREE.Bone;
  readonly jaw: THREE.Bone;
  readonly eyes: readonly THREE.Bone[];
  /** Sits on the forehead, where the word goes. */
  readonly word: THREE.Bone;
}

/** A part that has come off. It keeps its clothes and wounds, but has a skeleton of its own from now on. */
export interface TornPiece {
  readonly root: THREE.Object3D;
  readonly rig: Rig;
  /** Its middle on the resting body, and how big it is around that. */
  readonly middle: THREE.Vector3;
  readonly radius: number;
  setDetail(distance: number): void;
  dispose(): void;
}

/** One zombie's body, ready to place in the scene. */
export interface ZombieBody {
  readonly root: THREE.Object3D;
  readonly look: ZombieLook;
  readonly heads: readonly ZombieHead[];
  /** Parts that can come off, such as a helmet. Hide one by setting `visible`. */
  readonly pieces: ReadonlyMap<string, THREE.Object3D>;
  readonly rig: Rig;
  readonly outfit: string;
  /** Points on the skin that a laser can hit. */
  readonly spots: readonly HitSpot[];
  /** Where one of them is now, and which way the skin faces there. */
  whereIs(spot: HitSpot, point: THREE.Vector3, normal: THREE.Vector3): void;
  /** Shows the version that suits this distance. */
  setDetail(distance: number): void;
  /** Takes a part off the body, or several that stay together, in the pose they have now. */
  tear(...pieces: string[]): TornPiece;
  /** Whether it casts a shadow. */
  shade(on: boolean): void;
}

/** The versions of one part of an outfit, most detailed first. */
type Versions = THREE.BufferGeometry[];
/** The body itself is stored under this name, next to the parts that can come off. */
const BODY = 'body';

/** Loads one type of zombie and makes bodies from it. Finished bodies are kept and reused. */
export class ZombieModel {
  readonly outfits: readonly string[];
  private readonly idle: ZombieBody[] = [];
  private lastOutfit = '';
  private readonly type: ZombieType;
  private readonly shape: ZombieShape;
  /** Everything this zombie can touch while it moves. */
  private readonly reach = new THREE.Sphere();
  private readonly spots = new Map<string, readonly HitSpot[]>();

  private constructor(
    readonly name: ZombieTypeName,
    private readonly skeleton: THREE.Skeleton,
    private readonly rootBone: THREE.Bone,
    private readonly shapes: ReadonlyMap<string, ReadonlyMap<string, Versions>>,
    private readonly textures: ZombieTextures,
    private readonly probes: LightProbes,
  ) {
    this.outfits = [...shapes.keys()];
    this.type = ZOMBIE_TYPES[name];
    this.shape = this.measure();
  }

  static async load(name: ZombieTypeName, assets: Assets, probes: LightProbes): Promise<ZombieModel> {
    const picture = (kind: string, isColour: boolean) => assets.textures.get(`../zombies/${name}_${kind}.webp`, isColour);
    const [gltf, colour, normal, surface] = await Promise.all([
      assets.model(`zombies/${name}.glb`), picture('colour', true), picture('normal', false), picture('surface', false),
    ]);
    const shapes = new Map<string, Map<string, Versions>>();
    let skeleton: THREE.Skeleton | null = null;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      // Meshes are named "armoured_a_0" or "armoured_a_0_helmet": type, outfit, detail, and the part if it can come off.
      const [, outfit, detail, piece = BODY] = /_([a-z])_(\d)(?:_([a-z]\w*))?$/.exec(o.name) ?? [];
      if (!outfit || !detail) throw new Error(`Unexpected mesh name ${o.name}`);
      skeleton ??= o.skeleton;
      if (!shapes.has(outfit)) shapes.set(outfit, new Map());
      const parts = shapes.get(outfit)!;
      if (!parts.has(piece)) parts.set(piece, []);
      parts.get(piece)![Number(detail)] = o.geometry;
    });
    if (!skeleton) throw new Error(`${name} has no skeleton`);
    const bones = (skeleton as THREE.Skeleton).bones;
    const rootBone = bones.find((b) => !(b.parent instanceof THREE.Bone))!;
    return new ZombieModel(name, skeleton, rootBone, shapes, { colour, normal, surface }, probes);
  }

  /** What its skin and clothes look like. */
  get skin(): THREE.Texture {
    return this.textures.colour;
  }

  /** A body to use. Never the same outfit twice in a row, unless one is asked for. */
  take(outfit = this.nextOutfit()): ZombieBody {
    this.lastOutfit = outfit;
    const at = this.idle.findIndex((b) => b.outfit === outfit);
    return at >= 0 ? this.idle.splice(at, 1)[0]! : this.make(outfit);
  }

  giveBack(body: ZombieBody): void {
    body.root.removeFromParent();
    this.idle.push(body);
  }

  private nextOutfit(): string {
    const others = this.outfits.length > 1 ? this.outfits.filter((o) => o !== this.lastOutfit) : this.outfits;
    return others[Math.floor(Math.random() * others.length)]!;
  }

  private make(outfit: string): ZombieBody {
    const root = new THREE.Group();
    root.userData.kind = this.name;
    const rootBone = this.rootBone.clone(true);
    root.add(rootBone);
    const named = new Map<string, THREE.Bone>();
    rootBone.traverse((o) => o instanceof THREE.Bone && named.set(o.name, o));
    const bone = (name: string) => {
      const found = named.get(name);
      if (!found) throw new Error(`${this.name} has no bone called ${name}`);
      return found;
    };
    const skeleton = new THREE.Skeleton(this.skeleton.bones.map((b) => bone(b.name)), this.skeleton.boneInverses);
    const { material, look } = makeZombieMaterial(this.textures, this.probes.heights, this.shape);
    const pieces = new Map<string, THREE.Object3D>();
    const versions: THREE.Object3D[][] = [];
    const first = new Map<string, THREE.SkinnedMesh>();
    for (const [piece, geometries] of this.shapes.get(outfit)!) {
      const holder = new THREE.Group();
      const meshes = geometries.map((geometry) => {
        const mesh = new THREE.SkinnedMesh(geometry, material);
        mesh.bind(skeleton, new THREE.Matrix4());
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.boundingSphere = this.reach;
        return mesh;
      });
      holder.add(...meshes);
      root.add(holder);
      versions.push(meshes);
      first.set(piece, meshes[0]!);
      if (piece !== BODY) pieces.set(piece, holder);
    }
    const show = (all: readonly THREE.Object3D[][], distance: number) => {
      for (const meshes of all) {
        const wanted = Math.min(this.type.detailFrom.filter((from) => distance >= from).length, meshes.length) - 1;
        meshes.forEach((mesh, i) => (mesh.visible = i === wanted));
      }
    };
    const setDetail = (distance: number) => show(versions, distance);
    setDetail(0);
    const whereIs = (spot: HitSpot, point: THREE.Vector3, normal: THREE.Vector3) => {
      // The most detailed version is always there, even while a simpler one is drawn.
      const mesh = first.get(spot.piece)!;
      mesh.applyBoneTransform(spot.vertex, point.copy(spot.rest)).applyMatrix4(mesh.matrixWorld);
      moved.multiplyMatrices(skeleton.bones[spot.bone]!.matrixWorld, skeleton.boneInverses[spot.bone]!);
      normal.copy(spot.normal).transformDirection(moved);
    };
    const rig = new Rig(skeleton);
    const tear = (...names: string[]): TornPiece => {
      for (const name of names) pieces.get(name)!.visible = false;
      const root = new THREE.Group();
      const rootBone = this.rootBone.clone(true);
      root.add(rootBone);
      const named = new Map<string, THREE.Bone>();
      rootBone.traverse((o) => o instanceof THREE.Bone && named.set(o.name, o));
      const own = new THREE.Skeleton(this.skeleton.bones.map((b) => named.get(b.name)!), this.skeleton.boneInverses);
      const parts = names.map((name) => this.shapes.get(outfit)!.get(name)!);
      const sets = parts.map((geometries) => geometries.map((geometry) => {
        const mesh = new THREE.SkinnedMesh(geometry, material);
        mesh.bind(own, new THREE.Matrix4());
        mesh.castShadow = mesh.receiveShadow = true;
        // It may fly far away from where its skeleton started.
        mesh.frustumCulled = false;
        return mesh;
      }));
      root.add(...sets.flat());
      show(sets, 0);
      const loose = new Rig(own);
      loose.turn.forEach((turn, i) => turn.copy(rig.turn[i]!));
      loose.shift.copy(rig.shift);
      loose.place();
      // Some bones are moved by hand, such as the one of a lamp on a chain.
      loose.at.forEach((at, i) => at.copy(rig.at[i]!));
      const [[detailed]] = parts as [Versions, ...Versions[]];
      if (!detailed!.boundingSphere) detailed!.computeBoundingSphere();
      const { center, radius } = detailed!.boundingSphere!;
      return { root, rig: loose, middle: center.clone(), radius, setDetail: (distance) => show(sets, distance), dispose: () => own.dispose() };
    };
    const shade = (on: boolean) => {
      for (const mesh of versions.flat()) mesh.castShadow = on;
    };
    const heads = headNames(this.skeleton).map((end): ZombieHead => ({
      head: bone(`head${end}`), jaw: bone(`jaw${end}`), eyes: [bone(`eye_l${end}`), bone(`eye_r${end}`)], word: bone(`word${end}`),
    }));
    return { root, look, outfit, spots: this.spotsOf(outfit), whereIs, setDetail, tear, shade, rig, heads, pieces };
  }

  private spotsOf(outfit: string): readonly HitSpot[] {
    let spots = this.spots.get(outfit);
    if (!spots) {
      const names = this.skeleton.bones.map((b) => b.name);
      spots = [...this.shapes.get(outfit)!].flatMap(([piece, [detailed]]) => findHitSpots(detailed!, piece, names, this.shape.foreheads, piece === BODY ? 260 : 60));
      this.spots.set(outfit, spots);
    }
    return spots;
  }

  /** Where the foreheads and the glowing part are, before any movement. */
  private measure(): ZombieShape {
    const rest = (name: string) => {
      const at = this.skeleton.bones.findIndex((b) => b.name === name);
      if (at < 0) throw new Error(`${this.name} has no bone called ${name}`);
      return new THREE.Vector3().setFromMatrixPosition(this.skeleton.boneInverses[at]!.clone().invert());
    };
    const box = new THREE.Box3();
    for (const parts of this.shapes.values()) for (const [first] of parts.values()) {
      first!.computeBoundingBox();
      box.union(first!.boundingBox!);
    }
    // The limbs move well outside the resting shape, so be generous.
    box.getBoundingSphere(this.reach);
    this.reach.radius *= 1.25;
    const { glow } = this.type;
    return {
      foreheads: headNames(this.skeleton).map((end) => rest(`word${end}`)),
      glow: glow ? { at: rest(glow.bone), radius: glow.radius, colour: new THREE.Color(...glow.colour) } : null,
    };
  }
}

const moved = new THREE.Matrix4();

/** Endings of the bone names of each head: '' for the first, then '_2', '_3' and so on. */
function headNames(skeleton: THREE.Skeleton): string[] {
  const ends = skeleton.bones.map((b) => /^word(_\d+)?$/.exec(b.name)).filter((m) => m !== null).map((m) => m[1] ?? '');
  return ends.sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
}
