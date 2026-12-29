import * as THREE from 'three';

/**
 * A skeleton that is posed by hand. Turns are given in the zombie's own space: x to its left, y up, z forward,
 * and nothing turned means the pose the model was made in. That makes "lean forward by 0.2" the same for every bone.
 */
export class Rig {
  /** Joints in the pose the model was made in. */
  readonly rest: readonly THREE.Vector3[];
  /** How far each bone is turned. Fill these in, then call `place` and `write`. */
  readonly turn: readonly THREE.Quaternion[];
  /** Where each joint is, after `place`. */
  readonly at: readonly THREE.Vector3[];
  readonly parent: readonly number[];
  /** Moves the whole body. */
  readonly shift = new THREE.Vector3();
  /** For each bone, itself and every bone that hangs on it. */
  readonly beyond: readonly (readonly number[])[];
  /** Bones that are placed by hand instead of staying at their parent's end. */
  private readonly loose = new Set<number>();
  /** Bones listed here only follow their parent, with this small turn of their own. */
  private readonly own = new Map<number, THREE.Quaternion>();
  private readonly index = new Map<string, number>();
  private readonly arms: readonly THREE.Vector3[];
  private readonly restTurn: readonly THREE.Quaternion[];
  /** The parent's resting turn, undone. */
  private readonly unrest: readonly THREE.Quaternion[];
  private readonly bones: readonly THREE.Bone[];
  private readonly restPlace: readonly THREE.Vector3[];

  constructor(skeleton: THREE.Skeleton) {
    const depth = (bone: THREE.Object3D): number => (bone.parent instanceof THREE.Bone ? 1 + depth(bone.parent) : 0);
    // Parents first, so one pass down the list is enough.
    const order = skeleton.bones.map((_, i) => i).sort((a, b) => depth(skeleton.bones[a]!) - depth(skeleton.bones[b]!));
    this.bones = order.map((i) => skeleton.bones[i]!);
    this.bones.forEach((bone, i) => this.index.set(bone.name, i));
    this.parent = this.bones.map((bone) => this.bones.indexOf(bone.parent as THREE.Bone));
    const rest = order.map((i) => skeleton.boneInverses[i]!.clone().invert());
    this.rest = rest.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
    this.restTurn = rest.map((m) => new THREE.Quaternion().setFromRotationMatrix(m));
    this.unrest = this.parent.map((p) => (p < 0 ? new THREE.Quaternion() : this.restTurn[p]!.clone().invert()));
    this.arms = this.parent.map((p, i) => (p < 0 ? this.rest[i]!.clone() : this.rest[i]!.clone().sub(this.rest[p]!)));
    this.restPlace = this.bones.map((bone) => bone.position.clone());
    this.beyond = this.parent.map((_, bone) => this.parent.flatMap((__, i) => {
      for (let at = i; at >= 0; at = this.parent[at]!) if (at === bone) return [i];
      return [];
    }));
    this.turn = this.bones.map(() => new THREE.Quaternion());
    this.at = this.rest.map((v) => v.clone());
  }

  has(name: string): boolean {
    return this.index.has(name);
  }

  find(name: string): number {
    const i = this.index.get(name);
    if (i === undefined) throw new Error(`No bone called ${name}`);
    return i;
  }

  /** Turns a bone and everything that hangs on it, around the zombie's own axes. */
  twist(bone: number, by: THREE.Quaternion): void {
    for (const i of this.beyond[bone]!) this.turn[i]!.premultiply(by);
  }

  /** From now on this bone goes wherever `at` says after `place`. */
  release(name: string): number {
    const i = this.find(name);
    this.loose.add(i);
    return i;
  }

  /** Moves the whole body after `place`. */
  raise(by: number): void {
    this.shift.y += by;
    for (const at of this.at) at.y += by;
  }

  /** Makes a bone follow its parent. Returns its own small turn, which can be changed at any time. */
  follow(name: string): THREE.Quaternion {
    const i = this.find(name);
    let own = this.own.get(i);
    if (!own) this.own.set(i, (own = new THREE.Quaternion()));
    return own;
  }

  /** Works out where every joint is. */
  place(): void {
    const { turn, at, parent, arms } = this;
    for (let i = 0; i < turn.length; i++) {
      const p = parent[i]!;
      const own = this.own.get(i);
      if (own && p >= 0) turn[i]!.multiplyQuaternions(turn[p]!, own);
      if (p < 0) at[i]!.copy(arms[i]!).add(this.shift);
      else at[i]!.copy(arms[i]!).applyQuaternion(turn[p]!).add(at[p]!);
    }
  }

  /** Where a point of the resting model that moves with a bone is now. Call after `place`. */
  point(bone: number, rest: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(rest).sub(this.rest[bone]!).applyQuaternion(this.turn[bone]!).add(this.at[bone]!);
  }

  /**
   * Bends a limb of two bones so that its end reaches `goal`, keeping the direction its middle joint already bends in,
   * or bending it towards `pole` when given. Returns how far the end falls short. The end keeps its own turn.
   */
  reach(upper: number, lower: number, end: number, goal: THREE.Vector3, pole?: THREE.Vector3): number {
    const start = this.at[upper]!;
    const a = this.arms[lower]!.length();
    const b = this.arms[end]!.length();
    line.copy(goal).sub(start);
    const wanted = line.length();
    const far = THREE.MathUtils.clamp(wanted, Math.abs(a - b) * 1.05, (a + b) * 0.998);
    line.divideScalar(Math.max(wanted, 1e-6));
    side.copy(pole ?? bend.copy(this.at[lower]!).sub(start));
    side.addScaledVector(line, -side.dot(line));
    if (side.lengthSq() < 1e-8) side.set(0, 0, 1).addScaledVector(line, -line.z);
    side.normalize();
    const along = (a * a - b * b + far * far) / (2 * far);
    middle.copy(start).addScaledVector(line, along).addScaledVector(side, Math.sqrt(Math.max(0, a * a - along * along)));
    tip.copy(start).addScaledVector(line, far);
    this.swing(upper, lower, start, middle);
    this.at[lower]!.copy(middle);
    this.swing(lower, end, middle, tip);
    this.at[end]!.copy(tip);
    return Math.max(0, wanted - far);
  }

  /** Turns a bone so that the next joint lies at `to`. */
  private swing(bone: number, next: number, from: THREE.Vector3, to: THREE.Vector3): void {
    now.copy(this.arms[next]!).applyQuaternion(this.turn[bone]!).normalize();
    wish.copy(to).sub(from).normalize();
    this.turn[bone]!.premultiply(swinging.setFromUnitVectors(now, wish));
  }

  /** Hands the pose to the bones that the model is drawn with. */
  write(): void {
    const { turn, parent, bones, unrest, restTurn } = this;
    for (let i = 0; i < bones.length; i++) {
      const q = bones[i]!.quaternion;
      const p = parent[i]!;
      if (p < 0) {
        q.multiplyQuaternions(turn[i]!, restTurn[i]!);
        bones[i]!.position.copy(this.restPlace[i]!).add(this.shift);
      } else {
        q.copy(turn[p]!).invert().multiply(turn[i]!).premultiply(unrest[i]!).multiply(restTurn[i]!);
        if (this.loose.has(i)) bones[i]!.position.copy(this.at[i]!).sub(this.at[p]!).applyQuaternion(swinging.copy(turn[p]!).multiply(restTurn[p]!).invert());
      }
    }
  }

  /** The distance between two neighbouring joints. */
  lengthTo(bone: number): number {
    return this.arms[bone]!.length();
  }
}

const line = new THREE.Vector3();
const side = new THREE.Vector3();
const bend = new THREE.Vector3();
const middle = new THREE.Vector3();
const tip = new THREE.Vector3();
const now = new THREE.Vector3();
const wish = new THREE.Vector3();
const swinging = new THREE.Quaternion();
