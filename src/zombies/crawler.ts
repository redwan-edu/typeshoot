import * as THREE from 'three';
import { Foothold, Gaze, aim, lean, type Motion, type Stride } from './motion';
import type { Rig } from './rig';

const DEG = Math.PI / 180;
/** How far each part of the back leans forward, in degrees. 90 is flat on the floor. */
const BACK: readonly (readonly [string, number])[] = [['hips', 90], ['spine_1', 86], ['spine_2', 80], ['spine_3', 72], ['spine_4', 62], ['spine_5', 52]];
const NECK: readonly (readonly [string, number])[] = [['neck_1', 34], ['neck_2', 20], ['head', 6]];
const PLANTED = 0.58;

interface Arm {
  readonly side: 1 | -1;
  readonly shoulder: number;
  readonly arm: number;
  readonly forearm: number;
  readonly hand: number;
  readonly along: THREE.Vector3;
  readonly palm: THREE.Vector3;
  readonly hold: Foothold;
  readonly offset: number;
}

/** Hauls itself along the floor: one hand grips and pulls while the other reaches ahead. */
export class Crawler implements Motion {
  onStep: ((limb: number) => void) | null = null;
  private readonly arms: readonly Arm[];
  private readonly tail: readonly number[];
  private readonly back: readonly { bone: number; degrees: number }[];
  private readonly neck: readonly { bone: number; degrees: number }[];
  private readonly gaze: Gaze;
  private phase: number;
  private time: number;
  private going = 1;
  /** 1 while it is thrown through the air. */
  private air = 0;
  private readonly tempo: number;

  constructor(private readonly rig: Rig, private readonly size: number, random: () => number) {
    const leans = ([name, degrees]: readonly [string, number]) => ({ bone: rig.find(name), degrees });
    this.back = BACK.map(leans);
    this.neck = NECK.map(leans);
    this.phase = random();
    this.time = random() * 50;
    this.tempo = 0.94 + random() * 0.12;
    this.arms = ([['l', 1, 0], ['r', -1, 0.5 + (random() - 0.5) * 0.12]] as const).map(([s, side, offset]) => ({
      side, offset, shoulder: rig.find(`shoulder_${s}`), arm: rig.find(`arm_${s}`), forearm: rig.find(`forearm_${s}`), hand: rig.find(`hand_${s}`),
      along: rig.rest[rig.find(`hand_${s}`)]!.clone().sub(rig.rest[rig.find(`forearm_${s}`)]!), palm: new THREE.Vector3(-side, 0, 0), hold: new Foothold(),
    }));
    this.tail = [1, 2, 3, 4].map((i) => rig.find(`tail_${i}`));
    for (const name of ['jaw', 'eye_l', 'eye_r', 'word']) rig.follow(name);
    this.gaze = new Gaze(rig, ['neck_1', 'neck_2', 'head'], [0.85, 0.3], 1);
  }

  restart(): void {
    for (const arm of this.arms) arm.hold.restart();
  }

  update({ dt, speed, toWorld, eye, act, hands, footing, rear = 0, tumble = 0 }: Stride): void {
    const { rig } = this;
    this.time += dt;
    this.air += ((footing > 0.5 ? 0 : 1) - this.air) * (1 - Math.exp(-dt * 14));
    this.going += THREE.MathUtils.clamp((speed > 0.05 ? 1 : 0) - this.going, -dt * 3, dt * 3);
    // Longer pulls when it hurries.
    const stride = (0.75 + 0.28 * Math.min(speed, 2)) * this.size;
    this.phase += (dt * speed * this.tempo) / stride;
    const w = this.phase * Math.PI * 2;
    const force = 0.3 + 0.7 * this.going;
    const slow = this.time * 1.3;
    const sway = Math.sin(w - 0.6) * this.going + Math.sin(slow) * 0.3 * (1 - this.going);
    // The chest rises as an arm takes the weight, twice in every round.
    const lift = 0.5 + 0.5 * Math.sin(2 * w - 0.9);
    const roll = sway * 9 * DEG;
    const yaw = sway * 11 * DEG;
    this.back.forEach(({ bone, degrees }, i) => lean(rig.turn[bone]!, (degrees * (1 - 0.72 * rear) - lift * (4 + i * 0.9) * force * (1 - rear)) * DEG, roll * (0.3 + 0.14 * i), yaw * (i < 3 ? -0.6 + 0.3 * i : 0.2 * i)));
    this.neck.forEach(({ bone, degrees }) => lean(rig.turn[bone]!, (degrees * (1 - 0.6 * rear) - lift * 3) * DEG, roll * 0.4 + Math.sin(w + 1.3) * 3 * DEG, yaw * 0.3));
    this.tail.forEach((bone, i) => lean(rig.turn[bone]!, (95 - 3 * i) * (1 - (0.55 - 0.12 * i) * rear) * DEG, 0, -yaw * 0.7 + Math.sin(w - 0.9 * (i + 1)) * (2 + 7 * this.going) * (1 + 0.4 * i) * DEG));
    // It surges forward with every pull, then hangs a moment.
    const surge = Math.sin(2 * w - 1.2) * 0.035 * this.going;
    rig.shift.set(sway * 0.02, 0.135 + lift * 0.014 + 0.42 * rear, -0.33 + 0.3 * rear + surge).sub(rig.rest[this.back[0]!.bone]!);
    for (const arm of this.arms) {
      const cycle = (((this.phase + arm.offset) % 1) + 1) % 1;
      const forward = Math.cos((cycle / PLANTED) * Math.PI) * (cycle < PLANTED ? 1 : -1);
      lean(rig.turn[arm.shoulder]!, 0, 0, -forward * 0.24 * arm.side * this.going).premultiply(rig.turn[this.back[5]!.bone]!);
      // The arms are worked out below; until then they go along with the shoulder.
      for (const bone of [arm.arm, arm.forearm, arm.hand]) rig.turn[bone]!.copy(rig.turn[arm.shoulder]!);
    }
    this.gaze.update(toWorld, eye, dt);
    act?.(rig);
    if (tumble) rig.twist(this.back[0]!.bone, own.setFromAxisAngle(RIGHT, tumble));
    rig.place();
    if (tumble) rig.raise(Math.max(0, 0.13 - Math.min(...this.neck.map(({ bone }) => rig.at[bone]!.y), ...this.tail.map((bone) => rig.at[bone]!.y))));
    toBody.copy(toWorld).invert();
    ahead.set(0, 0, stride / this.tempo).transformDirection(toWorld).multiplyScalar(stride / this.tempo);
    for (const [i, arm] of this.arms.entries()) {
      const cycle = (((this.phase + arm.offset) % 1) + 1) % 1;
      const start = rig.at[arm.arm]!;
      home.set(arm.side * 0.25, 0.035, start.z + 0.03).applyMatrix4(toWorld);
      if (footing > 0.5) {
        if (arm.hold.update(cycle, PLANTED, home, ahead, 0.15)) this.onStep?.(i);
      } else {
        arm.hold.restart();
      }
      goal.copy(footing > 0.5 ? arm.hold.at : home).applyMatrix4(toBody);
      // In the air the arms flap.
      if (this.air > 0.01) goal.lerp(other.set(arm.side * 0.45, 0.2, 0.3).applyQuaternion(rig.turn[this.back[4]!.bone]!).add(rig.at[arm.arm]!), this.air);
      // At the barricade both hands hold on to its top.
      if (rear > 0) goal.lerp(other.set(arm.side * 0.24, 1.13, 0.52), rear);
      pole.set(arm.side * 0.8, 0.75, -0.5);
      rig.reach(arm.arm, arm.forearm, arm.hand, goal, pole);
      const flat = (1 - Math.min(1, arm.hold.lifted * 1.3)) * (1 - this.air);
      along.set(arm.side * 0.12, -0.1 - 0.7 * (1 - flat), 1);
      down.set(0, -1, -0.15 * (1 - flat));
      aim(arm.along, arm.palm, along, down, rig.turn[arm.hand]!);
    }
    hands?.(rig);
  }
}

const RIGHT = new THREE.Vector3(1, 0, 0);
const own = new THREE.Quaternion();
const other = new THREE.Vector3();
const toBody = new THREE.Matrix4();
const ahead = new THREE.Vector3();
const home = new THREE.Vector3();
const goal = new THREE.Vector3();
const pole = new THREE.Vector3();
const along = new THREE.Vector3();
const down = new THREE.Vector3();
