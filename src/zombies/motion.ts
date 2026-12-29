import * as THREE from 'three';
import type { Pose } from './moves';
import type { Rig } from './rig';

/** What a zombie's body needs to know each frame. */
export interface Stride {
  readonly dt: number;
  /** Metres per second it moves forwards. */
  readonly speed: number;
  /** From the zombie's own space to the station's. */
  readonly toWorld: THREE.Matrix4;
  /** The player's eye, in the station's coordinates. */
  readonly eye: THREE.Vector3;
  /** 0 to 1: how much feet and hands are held to the floor. 0 in the air. */
  readonly footing: number;
  /** A pose that takes over the body, and how much, 0 to 1. */
  readonly over?: { readonly pose: Pose; readonly share: number; readonly looks?: boolean } | null;
  /** How far the hips sink, in leg lengths. */
  readonly crouch?: number;
  /** How high the bodies are piled at a place, in the station's coordinates. */
  readonly pile?: ((x: number, z: number) => number) | undefined;
  /** For the Crawler: how far it has pulled itself up at the barricade, 0 to 1. */
  readonly rear?: number;
  /** For those that crawl: turned head over heels while thrown, in radians. */
  readonly tumble?: number;
  /** True while there is a flat floor under the zombie. */
  readonly floor?: boolean;
  /** Changes the body before the limbs that touch the floor are worked out. */
  readonly act?: (rig: Rig) => void;
  /** Moves the hands, once the rest of the body is where it should be. */
  readonly hands?: (rig: Rig) => void;
}

/** One way of getting about: on two legs, dragging along on the hands, or crawling on many arms. */
export interface Motion {
  /** Called when a foot or hand comes down. */
  onStep: ((limb: number) => void) | null;
  update(stride: Stride): void;
  /** Forgets where feet and hands were, after the zombie was moved somewhere else. */
  restart(): void;
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Turns a head to the player. The movement of the walk stays in it. */
export class Gaze {
  private readonly chain: readonly { bones: readonly number[]; part: number }[];
  private readonly head: number;
  private yaw = 0;
  private pitch = 0;

  /** `bones` runs from the lowest bone that turns up to the head. */
  constructor(private readonly rig: Rig, bones: readonly string[], private readonly gaze: readonly [share: number, lag: number], private readonly most = 1.1) {
    const at = bones.map((name) => rig.find(name));
    this.head = at.at(-1)!;
    // The higher the bone, the more it turns. Everything above a bone turns with it.
    const total = (at.length * (at.length + 3)) / 2;
    this.chain = at.map((_, i) => ({ bones: at.slice(i), part: (i + 2) / total }));
  }

  /** `most` below 1 lets the head go, for example while the zombie lies on the floor. */
  update(toWorld: THREE.Matrix4, eye: THREE.Vector3, dt: number, most = 1): void {
    const { rig, head } = this;
    rig.place();
    const to = point.copy(eye).applyMatrix4(undo.copy(toWorld).invert()).sub(rig.at[head]!);
    const facing = ahead.copy(Z).applyQuaternion(rig.turn[head]!);
    const lag = this.gaze[1];
    const share = this.gaze[0] * most;
    const { clamp } = THREE.MathUtils;
    const wantYaw = clamp(Math.atan2(to.x, to.z), -this.most, this.most) - Math.atan2(facing.x, facing.z);
    const wantPitch = clamp(Math.atan2(to.y, Math.hypot(to.x, to.z)), -0.6, 0.9) - Math.atan2(facing.y, Math.hypot(facing.x, facing.z));
    const ease = 1 - Math.exp(-dt / lag);
    this.yaw += (clamp(wantYaw * share, -1, 1) - this.yaw) * ease;
    this.pitch += (clamp(wantPitch * share, -0.9, 0.9) - this.pitch) * ease;
    for (const { bones, part } of this.chain) {
      turn.setFromAxisAngle(Y, this.yaw * part).multiply(tilt.setFromAxisAngle(X, -this.pitch * part));
      for (const bone of bones) rig.turn[bone]!.premultiply(turn);
    }
  }
}

/** A hand that is put down, carries weight, and is lifted to the next spot. */
export class Foothold {
  /** Where it is now, in the station's coordinates. */
  readonly at = new THREE.Vector3();
  /** 0 on the floor, 1 at the highest point of a step. */
  lifted = 0;
  private readonly from = new THREE.Vector3();
  private readonly next = new THREE.Vector3();
  private down = true;
  private fresh = true;

  /**
   * `phase` runs from 0 to 1 over one step, of which the first `planted` part is spent on the floor.
   * `home` is where the hand would rest under the body, and `ahead` how far the body moves during one step.
   * Returns true at the moment it comes down.
   */
  update(phase: number, planted: number, home: THREE.Vector3, ahead: THREE.Vector3, height: number): boolean {
    if (this.fresh) {
      this.at.copy(home).addScaledVector(ahead, planted / 2 - Math.min(phase, planted));
      this.next.copy(this.at);
      this.from.copy(this.at);
      this.fresh = false;
      this.down = true;
    }
    if (phase < planted) {
      const landed = !this.down;
      if (landed) this.at.copy(this.next).setY(home.y);
      this.down = true;
      this.lifted = 0;
      return landed;
    }
    if (this.down) this.from.copy(this.at);
    this.down = false;
    const t = (phase - planted) / (1 - planted);
    // Halfway through its time on the floor, the body will be right above the new spot.
    this.next.copy(home).addScaledVector(ahead, planted / 2 + 1 - phase);
    this.lifted = Math.sin(Math.PI * t);
    this.at.lerpVectors(this.from, this.next, t * t * (3 - 2 * t));
    this.at.y = home.y + height * this.lifted;
    return false;
  }

  restart(): void {
    this.fresh = true;
  }
}

/** The turn that takes one pair of directions to another. */
export function aim(restAlong: THREE.Vector3, restSide: THREE.Vector3, along: THREE.Vector3, side: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  out.setFromRotationMatrix(frame(along, side, frameA));
  return out.multiply(tilt.setFromRotationMatrix(frame(restAlong, restSide, frameB)).invert());
}

function frame(along: THREE.Vector3, side: THREE.Vector3, out: THREE.Matrix4): THREE.Matrix4 {
  const a = basisA.copy(along).normalize();
  const s = basisB.copy(side);
  s.addScaledVector(a, -s.dot(a)).normalize();
  return out.makeBasis(a, s, basisC.crossVectors(a, s));
}

/** Leaning forward, then rolling to the right and turning to the left. All in radians. */
export const lean = (out: THREE.Quaternion, forward: number, roll = 0, yaw = 0): THREE.Quaternion => out.setFromEuler(angle.set(forward, yaw, -roll, 'YZX'));

export const noise = (n: number): number => (Math.abs(Math.sin(n * 127.1 + 11.7)) * 43758.5453) % 1;

const undo = new THREE.Matrix4();
const frameA = new THREE.Matrix4();
const frameB = new THREE.Matrix4();
const point = new THREE.Vector3();
const ahead = new THREE.Vector3();
const basisA = new THREE.Vector3();
const basisB = new THREE.Vector3();
const basisC = new THREE.Vector3();
const turn = new THREE.Quaternion();
const tilt = new THREE.Quaternion();
const angle = new THREE.Euler();
