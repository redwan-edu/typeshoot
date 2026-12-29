import * as THREE from 'three';
import { PILLARS, PLATFORM, TRACK } from '../config/tuning';
import { Ragdoll, type Ball, type Fall, type Limb } from './ragdoll';
import type { TornPiece } from './zombieModel';

/** What its joints are called, for those parts that have any. The others are stiff. */
const ARM: Limb = { bone: (usual) => (/^(arm|forearm|hand)_l$/.test(usual) ? usual : null), follows: 'arm_l' };
/** One of The Hive's bodies: a chest, two arms and a head. `end` is the ending of its bones' names. */
const torso = (end: string): Limb => ({
  bone: (usual) => {
    const own = { spine_5: 'chest', neck_1: 'neck' }[usual] ?? (/^(head|word|(arm|forearm|hand)_[lr])$/.test(usual) ? usual : null);
    return own && own + end;
  },
  follows: `chest${end}`,
});

/** What it sounds like when it hits something. `force` from 0 to 1. */
export type Lands = (at: THREE.Vector3, force: number, stiff: boolean) => void;

const GRAVITY = 9.8;
const STEP = 1 / 120;
/** Seconds after which nothing rolls any more. */
const RESTS = 6;

/** A part of a zombie that has come off: it flies, bounces or flops down, and stays where it ends up. */
export class LoosePiece {
  /** Add this to the scene. */
  readonly group = new THREE.Group();
  readonly balls: readonly Ball[];
  private readonly toWorld = new THREE.Matrix4();
  private readonly ragdoll: Ragdoll | null = null;
  /** The middle of a stiff piece, and where that was when it came off. */
  private readonly at = new THREE.Vector3();
  private readonly start = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly spin = new THREE.Vector3();
  private readonly radius: number;
  private left = 0;
  private time = 0;
  private landed = false;
  private still = false;

  /**
   * `toWorld` is where the zombie's own space lies in the station, `speed` how it flies off, in metres per second.
   * `size` makes what is left of a thick body as thick.
   */
  constructor(private readonly torn: TornPiece, name: string, toWorld: THREE.Matrix4, private readonly speed: THREE.Vector3, size: number, random: () => number, private readonly lands: Lands) {
    const { root, rig } = torn;
    this.toWorld.copy(toWorld);
    root.matrixAutoUpdate = false;
    root.matrix.copy(toWorld);
    this.group.add(root);
    this.group.matrixAutoUpdate = false;
    const end = /^body_(\d+)$/.exec(name)?.[1];
    const limb = name === 'arm_l' ? ARM : end ? torso(end === '1' ? '' : `_${end}`) : null;
    this.radius = torn.radius * Math.cbrt(Math.abs(toWorld.determinant())) * 0.72;
    if (limb) {
      if (end) for (const bone of ['jaw', 'eye_l', 'eye_r']) rig.follow(bone + limb.follows.slice(5)).setFromAxisAngle(X, bone === 'jaw' ? 0.5 : 0);
      const any = () => (random() - 0.5) * 2;
      const fall: Fall = { legs: [0, 0], back: 0, arms: end ? 0.15 : 0.05, neck: 0.05, yields: 0.3, pushes: end ? [] : [[0, 'wrist_l', any() * 2.5, 1.5, any() * 2.5]] };
      this.ragdoll = new Ragdoll(rig, toWorld, fall, 0, 0, 0, size, random, { limb });
      this.ragdoll.fling(speed);
      this.balls = this.ragdoll.balls;
    } else {
      rig.write();
      // A stiff piece hangs on one bone.
      rig.point(rig.find(name === 'helmet' || name === 'head_1' ? 'head' : name), torn.middle, this.start).applyMatrix4(toWorld);
      this.at.copy(this.start);
      this.spin.set(random() - 0.5, (random() - 0.5) * 0.6, random() - 0.5).multiplyScalar(16);
      this.balls = [{ at: this.at, radius: this.radius }];
    }
    this.place();
  }

  update(dt: number, others: readonly Ball[], sunk = 0): void {
    const { ragdoll } = this;
    if (ragdoll) {
      const was = this.landed;
      ragdoll.update(dt, others);
      if (!was && ragdoll.middle.at.y < 0.28) this.touch(0.7);
    } else if (!this.still) {
      this.left = Math.min(this.left + dt, 0.05);
      for (; this.left >= STEP; this.left -= STEP) this.roll(others);
    }
    if (!this.still || sunk > 0) this.place(sunk);
    if (ragdoll?.still) this.still = true;
  }

  setDetail(distance: number): void {
    this.torn.setDetail(distance);
  }

  /** The middle of it now. */
  get middle(): THREE.Vector3 {
    return this.ragdoll?.middle.at ?? this.at;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.torn.dispose();
  }

  private touch(force: number): void {
    this.landed = true;
    this.lands(this.middle, force, !this.ragdoll);
  }

  /** Flies as one stiff lump, bounces, and rolls out. */
  private roll(others: readonly Ball[]): void {
    const { at, speed, spin, radius } = this;
    this.time += STEP;
    speed.y -= GRAVITY * STEP;
    at.addScaledVector(speed, STEP);
    const fast = spin.length();
    if (fast > 1e-4) this.turn.premultiply(lean.setFromAxisAngle(axis.copy(spin).divideScalar(fast), fast * STEP)).normalize();
    // On the platform, or down between the rails.
    const floor = (at.x < PLATFORM.left ? TRACK.stones : 0) + radius;
    if (at.y < floor && speed.y < 0) {
      at.y = floor;
      const hard = -speed.y;
      speed.y = hard > 0.5 ? hard * 0.42 : 0;
      if (hard > 0.7) this.touch(Math.min(1, hard / 5));
      // Whatever touches the floor starts to roll over it.
      const share = hard > 0.5 ? 0.45 : 0.06;
      spin.lerp(axis.set(speed.z / radius, spin.y * 0.8, -speed.x / radius), share);
      speed.x *= hard > 0.5 ? 0.78 : 0.988;
      speed.z *= hard > 0.5 ? 0.78 : 0.988;
    }
    for (const ball of others) this.pushOff(ball.at.x, ball.at.y, ball.at.z, ball.radius);
    for (const { x, distance, halfSize } of PILLARS) {
      const [dx, dz] = [at.x - x, at.z + distance];
      const [ox, oz] = [halfSize + radius - Math.abs(dx), halfSize + radius - Math.abs(dz)];
      if (ox <= 0 || oz <= 0) continue;
      const side = ox < oz ? 'x' : 'z';
      at[side] += side === 'x' ? Math.sign(dx) * ox : Math.sign(dz) * oz;
      speed[side] *= -0.4;
    }
    // Neither through the wall nor through the barricade.
    if (at.x > PLATFORM.right - radius) {
      at.x = PLATFORM.right - radius;
      speed.x *= -0.4;
    }
    if (at.z > -0.2 - radius && at.y < 1.1) {
      at.z = -0.2 - radius;
      speed.z *= -0.4;
    }
    if (this.landed && (this.time > RESTS || speed.length() + spin.length() * radius < 0.06)) this.still = true;
  }

  private pushOff(x: number, y: number, z: number, wide: number): void {
    const { at, speed, radius } = this;
    axis.set(at.x - x, at.y - y, at.z - z);
    const far = axis.length();
    if (far >= wide + radius || far < 1e-5) return;
    axis.divideScalar(far);
    at.addScaledVector(axis, Math.min(0.02, wide + radius - far));
    const into = speed.dot(axis);
    if (into < 0) speed.addScaledVector(axis, -into * 1.25).multiplyScalar(0.96);
  }

  private place(sunk = 0): void {
    const { group, torn, ragdoll } = this;
    if (ragdoll) {
      ragdoll.pose(this.toWorld);
      torn.rig.place();
      torn.rig.write();
      group.matrix.makeTranslation(0, -sunk, 0);
    } else {
      // Turned around its own middle.
      group.matrix.makeTranslation(this.at.x, this.at.y - sunk, this.at.z).multiply(matrix.makeRotationFromQuaternion(this.turn)).multiply(matrix.makeTranslation(-this.start.x, -this.start.y, -this.start.z));
    }
    group.updateMatrixWorld(true);
  }
}

const X = new THREE.Vector3(1, 0, 0);
const lean = new THREE.Quaternion();
const axis = new THREE.Vector3();
const matrix = new THREE.Matrix4();
