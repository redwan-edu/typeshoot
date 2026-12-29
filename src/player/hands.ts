import * as THREE from 'three';
import type { Assets } from '../world/assets';
import { weaponMaterial } from './weaponMaterials';

export type Side = 'l' | 'r';

/** A place and a direction. */
export class Place {
  constructor(readonly at = new THREE.Vector3(), readonly turn = new THREE.Quaternion()) {}

  copy(other: Place): this {
    this.at.copy(other.at);
    this.turn.copy(other.turn);
    return this;
  }

  /** Part of the way to another place. */
  towards(other: Place, share: number): this {
    this.at.lerp(other.at, share);
    this.turn.slerp(other.turn, share);
    return this;
  }
}

export interface SavedPlace {
  at: [number, number, number];
  turn: [number, number, number, number];
}

const FINGERS = ['thumb', 'point', 'middle', 'ring', 'pink'] as const;
export type Finger = (typeof FINGERS)[number];
/** How far each finger is open: 0 closed around what it holds, 1 straight. Below 0 it closes even further. `all` is for those not named. */
export type Curl = { readonly [finger in Finger | 'all']?: number };

const BONES = { l: ['L_arm_02', 'L_elbow_03', 'L_wrist_04'], r: ['R_arm_025', 'R_elbow_026', 'R_wrist_027'] } as const;

export interface Reach {
  elbow: THREE.Vector3;
  shoulder: THREE.Vector3;
}

/**
 * Finds the elbow of an arm that reaches from the shoulder to the wrist. `pole` is the side the elbow points to.
 * When the wrist is too far away, the shoulder comes along.
 */
export function bendArm(shoulder: THREE.Vector3, wrist: THREE.Vector3, upper: number, fore: number, pole: THREE.Vector3, out: Reach): Reach {
  const along = out.elbow.subVectors(wrist, shoulder);
  let far = along.length();
  along.divideScalar(Math.max(far, 1e-6));
  const most = (upper + fore) * 0.995;
  out.shoulder.copy(shoulder);
  if (far > most) out.shoulder.addScaledVector(along, far - most);
  far = Math.min(most, Math.max(Math.abs(upper - fore) + 0.02, far));
  const before = (upper * upper - fore * fore + far * far) / (2 * far);
  const aside = Math.sqrt(Math.max(0, upper * upper - before * before));
  outwards.copy(pole).addScaledVector(along, -pole.dot(along)).normalize();
  out.elbow.multiplyScalar(before).add(out.shoulder).addScaledVector(outwards, aside);
  return out;
}

class Arm {
  private readonly bones: readonly THREE.Object3D[];
  private readonly rest: readonly THREE.Quaternion[];
  private readonly lengths: readonly [number, number];
  /** Directions of the resting arm: shoulder to elbow, and elbow to wrist. */
  private readonly ways: readonly [THREE.Vector3, THREE.Vector3];
  /** The open hand seen from its wrist: along the fingers, and out of the palm. */
  private readonly hand: THREE.Quaternion;

  constructor(side: Side, root: THREE.Object3D, rest: Record<string, SavedPlace>, readonly mesh: THREE.SkinnedMesh) {
    this.bones = BONES[side].map((name) => root.getObjectByName(name)!);
    const places = BONES[side].map((name) => rest[name]!);
    this.rest = places.map(({ turn }) => new THREE.Quaternion(...turn));
    const [shoulder, elbow, wrist] = places.map(({ at }) => new THREE.Vector3(...at)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    this.lengths = [shoulder.distanceTo(elbow), elbow.distanceTo(wrist)];
    this.ways = [elbow.clone().sub(shoulder).normalize(), wrist.clone().sub(elbow).normalize()];
    const knuckle = (finger: string): THREE.Vector3 => {
      let bone: THREE.Object3D | null = null;
      this.bones[2]!.traverse((b) => b.name.startsWith(`${side.toUpperCase()}_${finger}1`) && (bone = b));
      return from(bone!);
    };
    const from = (bone: THREE.Object3D): THREE.Vector3 => {
      const at = bone.position.clone();
      for (let up = bone.parent!; up !== this.bones[2]; up = up.parent!) at.applyQuaternion(up.quaternion).add(up.position);
      return at;
    };
    const palm = knuckle('point').cross(knuckle('pink'));
    if (side === 'l') palm.negate();
    this.hand = frame(knuckle('middle'), palm).invert();
  }

  /** Puts the wrist in its place and lets the elbow and sleeve follow. */
  reach(wrist: Place, shoulder: THREE.Vector3, pole: THREE.Vector3): void {
    const [arm, elbow, hand] = this.bones as [THREE.Object3D, THREE.Object3D, THREE.Object3D];
    bendArm(shoulder, wrist.at, ...this.lengths, pole, bent);
    way.subVectors(bent.elbow, bent.shoulder).normalize();
    upper.setFromUnitVectors(this.ways[0], way).multiply(this.rest[0]!);
    way.subVectors(wrist.at, bent.elbow).normalize();
    lower.setFromUnitVectors(this.ways[1], way);
    // Turning your hand over turns the forearm half as far.
    const turned = twist.copy(wrist.turn).multiply(back.copy(this.rest[2]!).invert()).multiply(back.copy(lower).invert());
    const share = turned.x * way.x + turned.y * way.y + turned.z * way.z;
    turned.set(way.x * share, way.y * share, way.z * share, turned.w);
    if (turned.lengthSq() < 1e-6) turned.identity();
    else turned.normalize();
    if (turned.w < 0) turned.set(-turned.x, -turned.y, -turned.z, -turned.w);
    lower.premultiply(turned.slerp(NONE, 0.5)).multiply(this.rest[1]!);
    arm.position.copy(bent.shoulder);
    arm.quaternion.copy(upper);
    elbow.quaternion.copy(upper).invert().multiply(lower);
    hand.quaternion.copy(lower).invert().multiply(wrist.turn);
  }

  /** The turn of the wrist for an open hand that points along `fingers` with its palm towards `palm`. */
  facing(fingers: THREE.Vector3, palm: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    return out.copy(frame(fingers, palm)).multiply(this.hand);
  }
}

/** Both gloved arms, attached to the camera. */
export class Hands {
  /** Everything in it uses the axes of the camera. */
  readonly group = new THREE.Group();
  private arms: Record<Side, Arm> | null = null;
  private readonly fingers = new Map<string, { bone: THREE.Object3D; open: THREE.Quaternion; of: Finger }>();
  /** The last bone of the left index finger. */
  private tip!: THREE.Object3D;

  async load({ model }: Assets, rest: Record<string, SavedPlace>): Promise<void> {
    const { scene } = await model('weapon/arms.glb');
    const skin = scene.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    skin.material = weaponMaterial(skin.material as THREE.MeshStandardMaterial, 'cloth');
    const halves = splitArms(skin);
    skin.parent!.add(halves.l, halves.r);
    skin.removeFromParent();
    // The shoulders hang on this bone. Nothing else moves them.
    const root = scene.getObjectByName('root_01')!;
    for (let bone: THREE.Object3D | null = root; bone; bone = bone.parent) {
      bone.position.set(0, 0, 0);
      bone.quaternion.identity();
      bone.scale.setScalar(1);
    }
    this.arms = { l: new Arm('l', root, rest, halves.l), r: new Arm('r', root, rest, halves.r) };
    root.traverse((bone) => {
      const of = FINGERS.find((finger) => bone.name.startsWith(finger, 2));
      if (of) this.fingers.set(bone.name, { bone, open: bone.quaternion.clone(), of });
      if (bone.name.startsWith('L_point3')) this.tip = bone;
    });
    this.group.add(scene);
  }

  reach(side: Side, wrist: Place, shoulder: THREE.Vector3, pole: THREE.Vector3): void {
    this.arms![side].reach(wrist, shoulder, pole);
  }

  facing(side: Side, fingers: THREE.Vector3, palm: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    return this.arms![side].facing(fingers, palm, out);
  }

  show(side: Side, visible: boolean): void {
    this.arms![side].mesh.visible = visible;
  }

  /** Moves the fingers towards a grip, by this share. */
  curl(grip: Record<string, THREE.Quaternion>, open: Curl = {}, share = 1): void {
    for (const [name, closed] of Object.entries(grip)) {
      const finger = this.fingers.get(name)!;
      goal.copy(finger.open).slerp(closed, 1 - (open[finger.of] ?? open.all ?? 0));
      if (share < 1) finger.bone.quaternion.slerp(goal, share);
      else finger.bone.quaternion.copy(goal);
    }
  }

  /** The end of your left index finger as it is bent now, seen from the wrist. */
  fingertip(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.tip.position).multiplyScalar(0.95);
    for (let bone = this.tip; !bone.name.startsWith('L_wrist'); bone = bone.parent!) out.applyQuaternion(bone.quaternion).add(bone.position);
    return out;
  }
}

/** The model has both arms in one piece. Each needs its own, so that one can stay out of sight. */
function splitArms(skin: THREE.SkinnedMesh): Record<Side, THREE.SkinnedMesh> {
  const { index, attributes } = skin.geometry;
  const joints = attributes.skinIndex as THREE.BufferAttribute;
  const weights = attributes.skinWeight as THREE.BufferAttribute;
  const lists: Record<Side, number[]> = { l: [], r: [] };
  const sideOf = (vertex: number): Side => {
    let best = 0;
    for (let i = 1; i < 4; i++) if (weights.getComponent(vertex, i) > weights.getComponent(vertex, best)) best = i;
    return skin.skeleton.bones[joints.getComponent(vertex, best)]!.name.startsWith('L_') ? 'l' : 'r';
  };
  for (let i = 0; i < index!.count; i += 3) lists[sideOf(index!.getX(i))].push(index!.getX(i), index!.getX(i + 1), index!.getX(i + 2));
  const half = (side: Side) => {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(lists[side]);
    const mesh = new THREE.SkinnedMesh(geometry, skin.material);
    mesh.name = `arm_${side}`;
    mesh.bind(skin.skeleton, skin.bindMatrix);
    mesh.frustumCulled = false;
    return mesh;
  };
  return { l: half('l'), r: half('r') };
}

/** The turn whose x axis is `a` and whose y axis lies towards `b`. */
function frame(a: THREE.Vector3, b: THREE.Vector3): THREE.Quaternion {
  const x = a.clone().normalize();
  const y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

const NONE = new THREE.Quaternion();
const goal = new THREE.Quaternion();
const outwards = new THREE.Vector3();
const way = new THREE.Vector3();
const upper = new THREE.Quaternion();
const lower = new THREE.Quaternion();
const twist = new THREE.Quaternion();
const back = new THREE.Quaternion();
const bent: Reach = { elbow: new THREE.Vector3(), shoulder: new THREE.Vector3() };
