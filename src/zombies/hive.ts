import * as THREE from 'three';
import { Foothold, Gaze, lean, noise, type Motion, type Stride } from './motion';
import type { Rig } from './rig';

const DEG = Math.PI / 180;
const PLANTED = 0.66;
/** Bone name endings of the six bodies. */
const BODIES = ['', '_2', '_3', '_4', '_5', '_6'] as const;

interface Arm {
  readonly body: number;
  readonly bones: readonly [number, number, number];
  readonly rest: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  readonly pole: THREE.Vector3;
  /** Null for arms that reach for the player. */
  readonly hold: Foothold | null;
  readonly offset: number;
  readonly own: number;
}

/** Six fused bodies: eight arms carry the mass while the others claw at the air and every head looks for you. */
export class Hive implements Motion {
  onStep: ((limb: number) => void) | null = null;
  /** Bodies that are dead: they hang from the others. */
  readonly limp = new Set<number>();
  /** Set when all of it dies: the arms give way under the mass. */
  dead = false;
  /** 0 standing, 1 down. */
  private fallen = 0;
  private falling = 0;
  /** How far each body hangs down, 0 to 1. */
  private readonly hanging = BODIES.map(() => 0);
  private readonly root: number;
  private readonly bodies: readonly { chest: number; neck: number; head: number; own: number; gaze: Gaze }[];
  private readonly arms: readonly Arm[];
  private phase: number;
  private time: number;
  private going = 1;

  constructor(private readonly rig: Rig, private readonly size: number, random: () => number) {
    this.root = rig.find('hips');
    this.phase = random();
    this.time = random() * 50;
    this.bodies = BODIES.map((end, i) => ({
      chest: rig.find(`chest${end}`), neck: rig.find(`neck${end}`), head: rig.find(`head${end}`), own: i * 2.32,
      gaze: new Gaze(rig, [`neck${end}`, `head${end}`], [0.55, 0.35 + random() * 0.6], 0.9),
    }));
    const arm = (names: readonly string[], body: number, k: number): Arm => {
      const bones = names.map((n) => rig.find(n)) as unknown as Arm['bones'];
      const rest = bones.map((b) => rig.rest[b]!) as unknown as Arm['rest'];
      const onFloor = rest[2].y < 0.25;
      return { body, bones, rest, own: k * 1.7, offset: noise(k * 7.7), hold: onFloor ? new Foothold() : null, pole: rest[1].clone().sub(rest[0].clone().add(rest[2]).multiplyScalar(0.5)) };
    };
    this.arms = [
      ...BODIES.flatMap((end, i) => (['l', 'r'] as const).map((s, k) => arm([`arm_${s}${end}`, `forearm_${s}${end}`, `hand_${s}${end}`], i, i * 2 + k))),
      ...(['l', 'r'] as const).map((s, k) => arm([`arm_back_${s}`, `forearm_back_${s}`, `hand_back_${s}`], -1, 12 + k)),
    ];
    // Spread the steps out, so there is always something moving and always enough hands on the floor.
    const walking = this.arms.filter((a) => a.hold);
    walking.forEach((a, i) => Object.assign(a, { offset: ((i * 3) % walking.length) / walking.length + (random() - 0.5) * 0.06 }));
    for (const end of BODIES) for (const name of ['jaw', 'eye_l', 'eye_r', 'word']) rig.follow(name + end);
  }

  restart(): void {
    for (const { hold } of this.arms) hold?.restart();
  }

  update({ dt, speed, toWorld, eye, act, footing }: Stride): void {
    const { rig, root } = this;
    this.time += dt;
    this.going += THREE.MathUtils.clamp((speed > 0.05 ? 1 : 0) - this.going, -dt * 2, dt * 2);
    const stride = (0.36 + 0.34 * Math.min(speed, 1.6)) * this.size;
    this.phase += (dt * speed) / stride;
    const w = this.phase * Math.PI * 2;
    const t = this.time * 1.5;
    const force = 0.4 + 0.6 * this.going;
    // The mass rolls over its own arms like a sack on many legs.
    lean(rig.turn[root]!, (1.6 * Math.sin(2 * w) + 1.0 * Math.sin(t)) * force * DEG, 3.2 * Math.sin(w + 0.6) * force * DEG, (2.6 * Math.sin(w) + 1.5 * Math.sin(t * 0.7)) * force * DEG);
    rig.shift.set(0.03 * Math.sin(w) * force, (0.02 * Math.sin(2 * w + 0.5) - 0.012) * force, 0.025 * Math.sin(2 * w + 2) * this.going);
    if (this.dead) this.collapse(dt);
    for (const [i, body] of this.bodies.entries()) {
      this.hanging[i]! += ((this.limp.has(i) || this.dead ? 1 : 0) - this.hanging[i]!) * (1 - Math.exp(-dt * 6));
      const down = this.hanging[i]!;
      const live = (1 + (i > 2 ? 0.8 : 0)) * (1 - down);
      const p = t * (0.8 + 0.09 * i) + body.own;
      lean(own, (3.4 * live * Math.sin(p) + 13 * down) * DEG, 2.8 * live * Math.sin(p * 1.3 + 1) * DEG, 4 * live * Math.sin(p * 0.7 + 2) * DEG);
      rig.turn[body.chest]!.multiplyQuaternions(rig.turn[root]!, own);
      // A dead head still swings along a little with the walk.
      const swing = down * 5 * Math.sin(w + body.own);
      lean(rig.turn[body.neck]!, (3 * live * Math.sin(p + 0.8) + 34 * down + swing) * DEG, 0, (4 * live * Math.sin(p * 1.1) + 9 * down * Math.sin(body.own * 3)) * DEG);
      lean(rig.turn[body.head]!, (4 * live * Math.sin(p * 1.2 + 1.4) + 30 * down + swing) * DEG, 7 * live * Math.sin(p * 0.9 + body.own) * DEG, (6 * live * Math.sin(p + 0.6) + 14 * down * Math.sin(body.own * 5)) * DEG);
    }
    for (const arm of this.arms) for (const bone of arm.bones) rig.turn[bone]!.copy(rig.turn[arm.body < 0 ? root : this.bodies[arm.body]!.chest]!);
    this.bodies.forEach(({ gaze }, i) => gaze.update(toWorld, eye, dt, 1 - this.hanging[i]!));
    act?.(rig);
    rig.place();
    toBody.copy(toWorld).invert();
    ahead.set(0, 0, 1).transformDirection(toWorld).multiplyScalar(stride);
    for (const [i, arm] of this.arms.entries()) {
      const [upper, lower, hand] = arm.bones;
      if (arm.hold) {
        const cycle = (((this.phase + arm.offset) % 1) + 1) % 1;
        home.copy(arm.rest[2]);
        if (footing > 0.5) {
          if (arm.hold.update(cycle, PLANTED, home.applyMatrix4(toWorld), ahead, 0.15)) this.onStep?.(i);
          goal.copy(arm.hold.at).applyMatrix4(toBody);
        } else {
          arm.hold.restart();
          goal.copy(home).y += 0.1;
        }
        lean(rig.turn[hand]!, 0.75 * arm.hold.lifted);
      } else {
        const p = t * 1.35 + arm.own;
        goal.copy(arm.rest[2]);
        goal.x += 0.07 * Math.sin(p);
        goal.y += 0.09 * Math.sin(p * 1.21 + 1.2);
        goal.z += 0.10 * Math.sin(p * 0.83) + 0.04;
        lean(rig.turn[hand]!, 0.35 * Math.sin(p * 1.4), 0, 0.3 * Math.sin(p));
      }
      if (this.fallen > 0) {
        // Every arm drops to the floor beside the heap.
        const far = Math.hypot(goal.x, goal.z) || 1;
        const out = Math.max(far, 0.62 + 0.25 * noise(arm.own));
        other.set((goal.x / far) * out, 0.05 + 0.1 * noise(arm.own + 3), (goal.z / far) * out);
        goal.lerp(other, this.fallen);
      }
      rig.reach(upper, lower, hand, goal, arm.pole);
    }
  }

  /** Down it comes, faster and faster, with one small bounce. */
  private collapse(dt: number): void {
    const { rig, root } = this;
    this.falling += dt * 5.2;
    this.fallen += this.falling * dt;
    if (this.fallen > 1) {
      this.fallen = 1;
      this.falling *= this.falling > 0.6 ? -0.16 : 0;
    }
    const down = this.fallen;
    rig.shift.multiplyScalar(1 - down).y -= 0.44 * down;
    rig.turn[root]!.premultiply(lean(own, 11 * down * DEG, 9 * down * DEG));
  }
}

const other = new THREE.Vector3();
const own = new THREE.Quaternion();
const toBody = new THREE.Matrix4();
const ahead = new THREE.Vector3();
const home = new THREE.Vector3();
const goal = new THREE.Vector3();
