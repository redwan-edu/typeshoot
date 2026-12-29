import * as THREE from 'three';
import { POSE_BONES, Pose, type PoseBone } from './moves';

/**
 * Poses set by hand, for what nobody could be recorded doing: being thrown by a shockwave, getting up, climbing.
 * They use the same bones as the recorded movements, so the two can be mixed.
 */
interface Limbs {
  /** Degrees the arm is lifted above the shoulder line, swung forwards, and bent at the elbow. */
  readonly arm: readonly [up: number, front: number, elbow: number];
  /** Degrees the thigh is lifted forwards and outwards, and the knee is bent. */
  readonly leg: readonly [lift: number, out: number, knee: number, ankle?: number];
}
interface Shape {
  /** Lean of the hips forwards, to the left, and turned to the left. */
  readonly hips: readonly [number, number, number];
  /** Height of the hips in leg lengths, away from standing straight. */
  readonly low: number;
  readonly back?: number;
  /** How far the hips are ahead of the feet, in leg lengths. */
  readonly ahead?: number;
  /** Each part of the back and neck bends this much further than the one below. */
  readonly bend: readonly [forward: number, left?: number, turned?: number];
  readonly head: readonly [forward: number, left?: number, turned?: number];
  readonly left: Limbs;
  readonly right: Limbs;
}

const D = THREE.MathUtils.degToRad;
const turned = (forward: number, left = 0, yaw = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(D(forward), D(yaw), D(-left), 'YZX'));

function build(shape: Shape): Pose {
  const pose = new Pose();
  const all = new Map<PoseBone, THREE.Quaternion>();
  const put = (bone: PoseBone, parent: PoseBone | null, own: THREE.Quaternion) => {
    const turn = parent ? all.get(parent)!.clone().multiply(own) : own;
    all.set(bone, turn);
    turn.toArray(pose.turns as unknown as number[], POSE_BONES.indexOf(bone) * 4);
  };
  put('hips', null, turned(...shape.hips));
  const chain = ['hips', 'spine_1', 'spine_2', 'spine_3', 'spine_4', 'spine_5', 'neck_1', 'neck_2', 'head'] as const;
  for (let i = 1; i < chain.length; i++) {
    const own = i < 6 ? shape.bend : shape.head.map((v) => v! / 3) as [number, number, number];
    put(chain[i]!, chain[i - 1]!, turned(...own));
  }
  for (const [s, side, { arm, leg }] of [['l', 1, shape.left], ['r', -1, shape.right]] as const) {
    put(`shoulder_${s}`, 'spine_5', new THREE.Quaternion());
    put(`arm_${s}`, `shoulder_${s}`, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, D(-arm[1] * side), D(arm[0] * side), 'YZX')));
    put(`forearm_${s}`, `arm_${s}`, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, D(-arm[2] * side), 0)));
    put(`hand_${s}`, `forearm_${s}`, new THREE.Quaternion());
    put(`thigh_${s}`, 'hips', new THREE.Quaternion().setFromEuler(new THREE.Euler(D(-leg[0]), 0, D(leg[1] * side), 'ZXY')));
    put(`shin_${s}`, `thigh_${s}`, turned(leg[2]));
    put(`foot_${s}`, `shin_${s}`, turned(leg[3] ?? 0));
    put(`toes_${s}`, `foot_${s}`, new THREE.Quaternion());
  }
  pose.shift.set([0, shape.low, shape.ahead ?? 0]);
  return pose;
}

/** Swaps left and right. */
const swap = (s: Shape): Shape => ({
  ...s, hips: [s.hips[0], -s.hips[1], -s.hips[2]], bend: [s.bend[0], -(s.bend[1] ?? 0), -(s.bend[2] ?? 0)], head: [s.head[0], -(s.head[1] ?? 0), -(s.head[2] ?? 0)],
  left: s.right, right: s.left,
});

/** Key poses with the moment they are reached. Everything between is filled in smoothly. */
export class Sequence {
  private readonly a = new Pose();
  private readonly b = new Pose();
  private readonly keys: readonly [readonly { at: number; pose: Pose }[], readonly { at: number; pose: Pose }[]];
  readonly ends: number;

  constructor(shapes: readonly (readonly [at: number, shape: Shape])[], private readonly soft = 0.1) {
    this.keys = [shapes.map(([at, s]) => ({ at, pose: build(s) })), shapes.map(([at, s]) => ({ at, pose: build(swap(s)) }))];
    this.ends = shapes.at(-1)![0];
  }

  sample(time: number, out: Pose, mirrored = false): void {
    // Averages three moments close together, which rounds off the corners at each key pose.
    this.straight(time - this.soft, out, mirrored);
    this.straight(time, this.b, mirrored);
    out.mix(this.b, 0.5);
    this.straight(time + this.soft, this.b, mirrored);
    out.mix(this.b, 1 / 3);
  }

  private straight(time: number, out: Pose, mirrored: boolean): void {
    const keys = this.keys[mirrored ? 1 : 0];
    let i = 0;
    while (i < keys.length - 2 && time > keys[i + 1]!.at) i++;
    const [from, to] = [keys[i]!, keys[Math.min(i + 1, keys.length - 1)]!];
    const t = THREE.MathUtils.clamp((time - from.at) / Math.max(1e-6, to.at - from.at), 0, 1);
    out.turns.set(from.pose.turns);
    out.shift.set(from.pose.shift);
    out.planted.set(from.pose.planted);
    this.a.turns.set(to.pose.turns);
    this.a.shift.set(to.pose.shift);
    out.mix(this.a, t);
  }
}

const LANDED: Shape = { hips: [-86, 4, 6], low: -0.98, bend: [4], head: [26], left: { arm: [30, 34, 25], leg: [52, 16, 48, 30] }, right: { arm: [12, 40, 30], leg: [34, 12, 40, 30] } };

/** From being hit by the shockwave to landing on the back. Time runs from 0 to 1. */
export const FLUNG = new Sequence([
  [0, { hips: [6, 0, 0], low: -0.06, bend: [7], head: [30], left: { arm: [-25, 85, 15], leg: [38, 6, 22, 20] }, right: { arm: [-5, 75, 10], leg: [22, 8, 30, 20] } }],
  [0.45, { hips: [-46, 6, 5], low: -0.3, bend: [8, 0, 2], head: [34, 0, 0], left: { arm: [35, 70, 25], leg: [66, 14, 40, 25] }, right: { arm: [10, 60, 20], leg: [48, 12, 62, 25] } }],
  [1, LANDED],
], 0.06);

/** From lying on the back to standing. Times in seconds; stretch them to fit. */
export const GET_UP = new Sequence([
  [0, LANDED],
  // The arms drop to the floor.
  [0.24, { hips: [-88, 4, 6], low: -0.98, bend: [2], head: [14], left: { arm: [18, -4, 22], leg: [16, 14, 28, 30] }, right: { arm: [-24, -2, 20], leg: [8, 12, 14, 30] } }],
  [0.45, { hips: [-89, 3, 6], low: -0.99, bend: [1], head: [4, 6, 14], left: { arm: [12, -6, 20], leg: [10, 14, 18, 30] }, right: { arm: [-28, -2, 24], leg: [6, 12, 10, 30] } }],
  // Curls up and rolls onto one hand.
  [0.85, { hips: [-66, 12, 24], low: -0.93, bend: [13, 2, 5], head: [22, 0, -20], left: { arm: [-46, -10, 34], leg: [44, 20, 74, 10] }, right: { arm: [-20, 78, 26], leg: [36, 10, 58, 10] } }],
  // Sits on one hip with that hand on the floor, the other foot under it.
  [1.25, { hips: [-14, 22, 30], low: -0.80, bend: [9, 1, -3], head: [6, -8, -24], left: { arm: [-62, 10, 12], leg: [86, 34, 128, 20] }, right: { arm: [-48, 60, 40], leg: [104, 4, 104, 0] } }],
  // One knee and one foot on the floor, leaning over it.
  [1.65, { hips: [34, 8, 12], low: -0.55, bend: [10, 0, -2], head: [-16, 0, -8], left: { arm: [-68, 56, 14], leg: [6, 8, 102, 40] }, right: { arm: [-60, 62, 46], leg: [112, 6, 104, 0] } }],
  // Pushes up from the front foot.
  [2.05, { hips: [42, 3, 4], low: -0.26, bend: [6], head: [-18], left: { arm: [-76, 30, 14], leg: [30, 6, 72, 30] }, right: { arm: [-74, 24, 30], leg: [84, 6, 66, 0] } }],
  [2.45, { hips: [16, 0, 0], low: -0.06, bend: [4], head: [-6], left: { arm: [-80, 10, 16], leg: [18, 4, 26, 0] }, right: { arm: [-78, 10, 18], leg: [30, 4, 32, 0] } }],
]);

const ONE_KNEE: Shape = { hips: [30, 6, 10], low: -0.54, bend: [11, 0, -2], head: [10, 4, -8], left: { arm: [-68, 40, 24], leg: [4, 8, 104, 40] }, right: { arm: [-58, 62, 40], leg: [108, 8, 102, 0] } };

/** The Brute's leg gives way: down on one knee, its fist on the floor, and up again. Times in seconds. */
export const KNEEL = new Sequence([
  [0, { hips: [10, 0, 0], low: -0.1, bend: [4], head: [-10], left: { arm: [-50, 20, 30], leg: [20, 6, 40, 10] }, right: { arm: [-40, 30, 30], leg: [30, 6, 40, 0] } }],
  // It comes down hard, folds over, and lifts its head to look for you.
  [0.34, { ...ONE_KNEE, low: -0.57, bend: [15, 2, -2], head: [26, 6, -6] }],
  [0.95, { ...ONE_KNEE, hips: [34, 8, 12], bend: [13, 1, -1], head: [14, -4, -4] }],
  [1.45, { ...ONE_KNEE, head: [-18, 0, -8] }],
  [1.85, { hips: [42, 3, 4], low: -0.28, bend: [7], head: [-20], left: { arm: [-70, 30, 20], leg: [30, 6, 72, 30] }, right: { arm: [-66, 40, 34], leg: [84, 6, 66, 0] } }],
  [2.3, { hips: [14, 0, 0], low: -0.06, bend: [4], head: [-8], left: { arm: [-74, 10, 20], leg: [18, 4, 26, 0] }, right: { arm: [-72, 10, 24], leg: [30, 4, 32, 0] } }],
], 0.06);

/** In the air on the way down from the stairs. */
export const DROPPING = new Sequence([
  [0, { hips: [18, 0, 0], low: -0.1, bend: [6], head: [10], left: { arm: [-20, 30, 30], leg: [20, 6, 40, 30] }, right: { arm: [-30, 40, 30], leg: [60, 6, 60, 10] } }],
  [1, { hips: [4, 0, 0], low: -0.04, bend: [4], head: [18], left: { arm: [38, 34, 40], leg: [34, 10, 40, 10] }, right: { arm: [26, 24, 34], leg: [22, 10, 30, 10] } }],
], 0.12);

const KNEELING: Shape = { hips: [26, 0, 0], low: -0.56, bend: [9], head: [-20], left: { arm: [0, 78, 62], leg: [26, 14, 112, 40] }, right: { arm: [6, 74, 70], leg: [16, 12, 104, 40] } };

/** A leap over the barricade, onto someone who lies behind it. Time runs from 0 to 1. */
export const POUNCE = new Sequence([
  [0, { hips: [34, 0, 0], low: -0.3, bend: [8], head: [-26], left: { arm: [-30, -20, 40], leg: [66, 8, 88, 10] }, right: { arm: [-20, -10, 40], leg: [40, 8, 70, 20] } }],
  [0.3, { hips: [62, 4, 0], low: -0.02, bend: [2], head: [-46], left: { arm: [42, 78, 14], leg: [-6, 10, 34, 40] }, right: { arm: [30, 84, 22], leg: [30, 10, 74, 40] } }],
  [0.72, { hips: [44, -3, 0], low: -0.2, bend: [6], head: [-34], left: { arm: [30, 88, 18], leg: [82, 18, 118, 20] }, right: { arm: [34, 84, 26], leg: [72, 16, 112, 20] } }],
  [1, KNEELING],
], 0.05);

/** On its knees over you, swaying a little. */
export const MAUL = new Sequence([
  [0, KNEELING],
  [0.9, { ...KNEELING, hips: [34, 5, -4], bend: [11, 1, 2] }],
  [1.7, { ...KNEELING, hips: [24, -5, 5], bend: [8, -1, -2], low: -0.53 }],
  [2.6, { ...KNEELING, hips: [36, -2, -3], bend: [10, 1, 1] }],
  [3.6, { ...KNEELING, hips: [28, 5, 3], bend: [12, 0, -2] }],
  [4.6, { ...KNEELING, hips: [36, -4, 0], bend: [10] }],
], 0.2);

/** Up over the platform edge: hanging on the hands, one knee up, then the other foot. */
export const CLIMB = new Sequence([
  [0, { hips: [8, 0, 0], low: 0, bend: [2], head: [-22], left: { arm: [30, 86, 30], leg: [4, 4, 20, 20] }, right: { arm: [30, 86, 30], leg: [10, 4, 26, 20] } }],
  [0.6, { hips: [8, 4, 4], low: -0.06, bend: [3, 1], head: [-24], left: { arm: [-24, 84, 34], leg: [18, 6, 40, 40] }, right: { arm: [-24, 84, 34], leg: [104, 22, 96, 20] } }],
  [1.2, { hips: [50, 4, 4], low: -0.4, bend: [6], head: [-40], left: { arm: [-46, 80, 24], leg: [52, 14, 104, 40] }, right: { arm: [-46, 80, 24], leg: [122, 12, 112, 10] } }],
  [1.6, { hips: [48, 0, 0], low: -0.36, bend: [5], head: [-24], left: { arm: [-70, 50, 20], leg: [92, 8, 92, 0] }, right: { arm: [-70, 44, 24], leg: [66, 6, 88, 20] } }],
  [1.9, { hips: [20, 0, 0], low: -0.08, bend: [4], head: [-8], left: { arm: [-80, 12, 16], leg: [34, 4, 40, 0] }, right: { arm: [-78, 12, 18], leg: [20, 4, 28, 0] } }],
]);
