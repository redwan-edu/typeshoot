import * as THREE from 'three';
import type { Gait } from './gaits';
import { Gaze, noise, type Motion, type Stride } from './motion';
import { POSE_BONES, Pose, type Move, type Moves, type PoseBone } from './moves';
import type { Rig } from './rig';

/** They climb no higher than this, in metres. */
const HIGHEST = 0.5;
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const LEFT = new THREE.Vector3(1, 0, 0);
const RIGHT = new THREE.Vector3(-1, 0, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

interface Leg {
  readonly thigh: number;
  readonly shin: number;
  readonly foot: number;
  readonly toes: number;
  /** Points under the foot in the resting model: heel, ball and tip of the toes. */
  readonly heel: THREE.Vector3;
  readonly ball: THREE.Vector3;
  readonly tip: THREE.Vector3;
  /** Where heel and ball were in the last frame before any correction, in the station. */
  readonly last: [THREE.Vector3, THREE.Vector3];
  /** Correction that keeps the foot on its spot, in the station. */
  readonly hold: THREE.Vector3;
  readonly goal: THREE.Vector3;
  grip: number;
  /** 1 while the foot swings, so it clears the floor. */
  air: number;
  /** Height of whatever lies under the foot, in the zombie's own space. */
  under: number;
  fresh: boolean;
}

/** Moves a zombie on two legs with recorded human movement, and keeps its feet where they were put down. */
export class Biped implements Motion {
  onStep: ((limb: number) => void) | null = null;
  /** 1 while it walks, 0 while it stands. */
  going = 1;
  private readonly walk: Move;
  private readonly stand: Move;
  private readonly mirrored: boolean;
  private readonly bones: readonly number[];
  /** Turns the model's own arms and legs to where the recorded person's were. */
  private readonly lay: readonly THREE.Quaternion[];
  private readonly posture: readonly { bone: number; turn: THREE.Quaternion }[];
  private readonly legs: readonly [Leg, Leg];
  /** Height of the hips when standing straight. */
  private readonly standing: number;
  readonly legLength: number;
  private readonly pose = new Pose();
  private readonly other = new Pose();
  private clock: number;
  private standClock: number;
  private drop = 0;
  /** How far the whole body has climbed on what lies on the floor. */
  private climbed = 0;
  private readonly gaze: Gaze;
  private time: number;
  private readonly tempo: number;
  private readonly undo = new THREE.Matrix4();

  constructor(private readonly rig: Rig, private readonly gait: Gait, moves: Moves, private readonly size: number, random: () => number, walk?: string) {
    const move = (name: string) => {
      const found = moves.get(name);
      if (!found) throw new Error(`No movement called ${name}`);
      return found;
    };
    this.walk = move(walk ?? gait.walks[Math.floor(random() * gait.walks.length)]!);
    this.stand = move(gait.stand);
    this.mirrored = random() < 0.5;
    this.clock = random() * this.walk.seconds;
    this.standClock = random() * this.stand.seconds;
    this.time = random() * 100;
    this.tempo = 0.94 + random() * 0.12;
    this.bones = POSE_BONES.map((name) => rig.find(name));
    const towards = (from: string, to: string, wanted: THREE.Vector3) =>
      new THREE.Quaternion().setFromUnitVectors(rig.rest[rig.find(to)]!.clone().sub(rig.rest[rig.find(from)]!).normalize(), wanted);
    this.lay = POSE_BONES.map((name) => {
      const [, part, s] = /^(arm|forearm|hand|thigh|shin)_([lr])$/.exec(name) ?? [];
      if (!part) return new THREE.Quaternion();
      const wanted = part === 'thigh' || part === 'shin' ? DOWN : s === 'l' ? LEFT : RIGHT;
      const [from, to] = { arm: ['arm', 'forearm'], forearm: ['forearm', 'hand'], hand: ['forearm', 'hand'], thigh: ['thigh', 'shin'], shin: ['shin', 'foot'] }[part]!;
      return towards(`${from}_${s}`, `${to}_${s}`, wanted);
    });
    this.posture = (Object.entries(gait.posture) as [PoseBone, readonly [number, number, number]][]).map(([name, [forward, sideways, turned]]) => ({
      bone: rig.find(name),
      turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(...[forward, turned, sideways].map(THREE.MathUtils.degToRad) as [number, number, number], 'YZX')),
    }));
    const leg = (s: string): Leg => {
      const at = (name: string) => rig.rest[rig.find(`${name}_${s}`)]!;
      const [foot, toes] = [at('foot'), at('toes')];
      return {
        thigh: rig.find(`thigh_${s}`), shin: rig.find(`shin_${s}`), foot: rig.find(`foot_${s}`), toes: rig.find(`toes_${s}`),
        heel: new THREE.Vector3(foot.x, 0, foot.z - 0.03), ball: new THREE.Vector3(toes.x, 0, toes.z), tip: new THREE.Vector3(toes.x, 0, toes.z + 0.055),
        last: [new THREE.Vector3(), new THREE.Vector3()], hold: new THREE.Vector3(), goal: new THREE.Vector3(), grip: 0, air: 0, under: 0, fresh: true,
      };
    };
    this.legs = [leg('l'), leg('r')];
    this.gaze = new Gaze(rig, ['neck_1', 'neck_2', 'head'], gait.gaze);
    this.legLength = rig.lengthTo(this.legs[0].shin) + rig.lengthTo(this.legs[0].foot);
    const hips = rig.rest[rig.find('hips')]!;
    this.standing = this.legLength + rig.rest[this.legs[0].foot]!.y + hips.y - rig.rest[this.legs[0].thigh]!.y;
    for (const name of ['jaw', 'eye_l', 'eye_r', 'word', 'throat', 'chain', 'lamp', 'lens']) if (rig.has(name)) rig.follow(name);
  }

  /** Forgets where the feet were, after the zombie was moved somewhere else. */
  restart(): void {
    for (const leg of this.legs) {
      leg.fresh = true;
      leg.hold.set(0, 0, 0);
    }
  }

  update(stride: Stride): void {
    const { rig, pose, gait } = this;
    const { dt } = stride;
    this.time += dt;
    const pace = Math.abs(stride.speed);
    const over = stride.over?.share ?? 0;
    this.going += THREE.MathUtils.clamp((pace > 0.05 ? 1 : 0) - this.going, -dt * 3, dt * 3);
    // Play the walk faster to go faster, and leave the rest to longer steps.
    const natural = this.walk.speed * this.legLength * this.size;
    const wanted = Math.max(pace, 0.25) / natural;
    const rate = THREE.MathUtils.clamp(Math.sqrt(wanted) * this.tempo, gait.tempo[0], gait.tempo[1]);
    const longer = wanted / rate;
    // Backwards when it is pushed back.
    this.clock += Math.sign(stride.speed || 1) * dt * rate * Math.min(1, this.going * 1.6);
    this.standClock += dt;
    this.walk.sample(this.clock, pose, this.mirrored);
    if (this.going < 1) {
      this.stand.sample(this.standClock, this.other, this.mirrored);
      pose.mix(this.other, 1 - this.going * this.going * (3 - 2 * this.going));
    }
    if (stride.over) pose.mix(stride.over.pose, over);
    this.applyPose(over, stride.crouch ?? 0);
    this.gaze.update(stride.toWorld, stride.eye, dt, stride.over?.looks ? 1 : 1 - over * 0.8);
    stride.act?.(rig);
    rig.place();
    if (over > 0.01 && stride.floor !== false) this.restOnFloor();
    this.plantFeet(stride, 1 + (longer - 1) * this.going * (1 - over));
    stride.hands?.(rig);
  }

  private applyPose(over: number, crouch: number): void {
    const { rig, pose, bones, lay } = this;
    const { turns, shift } = pose;
    for (let i = 0; i < bones.length; i++) rig.turn[bones[i]!]!.set(turns[i * 4]!, turns[i * 4 + 1]!, turns[i * 4 + 2]!, turns[i * 4 + 3]!).multiply(lay[i]!);
    for (const { bone, turn } of this.posture) rig.twist(bone, eased.identity().slerp(turn, 1 - over));
    if (this.gait.belly) this.swingBelly(this.gait.belly * (1 - over));
    const hips = rig.rest[bones[0]!]!;
    const stomp = this.gait.stomp ? -this.gait.stomp * Math.max(...pose.planted) * this.going : 0;
    rig.shift.set(shift[0]! * this.legLength, this.standing + (shift[1]! + stomp - crouch) * this.legLength - hips.y, shift[2]! * this.legLength);
    if (this.gait.twitch > 0) this.jerk(this.gait.twitch * (1 - over));
  }

  /** A heavy belly swings to the side a moment after the hips do. */
  private swingBelly(amount: number): void {
    const { rig, clock, walk } = this;
    const sway = Math.sin((clock / walk.seconds) * Math.PI * 2 - 0.9) * amount * this.going;
    const bob = Math.sin((clock / walk.seconds) * Math.PI * 4) * amount * this.going;
    rig.twist(rig.find('spine_1'), small.setFromEuler(angle.set(bob * 0.03, sway * 0.07, sway * 0.085, 'YZX')));
    rig.twist(rig.find('spine_4'), small.setFromEuler(angle.set(-bob * 0.02, -sway * 0.05, -sway * 0.06, 'YZX')));
  }

  /** Lying, falling or getting up: no part of the body sinks into the floor. */
  private restOnFloor(): void {
    const { rig } = this;
    let deepest = 0;
    for (const [name, thick] of RESTING) deepest = Math.min(deepest, rig.at[rig.find(name)]!.y - thick);
    if (deepest < 0) rig.raise(-deepest);
  }

  /** Small sudden jerks of the head and shoulders. */
  private jerk(strength: number): void {
    const t = this.time * 1.7;
    const beat = Math.floor(t);
    const chance = noise(beat * 3.1);
    if (chance > 0.35 + strength * 0.4) return;
    const p = t - beat;
    const pulse = Math.exp(-p * 7) * Math.min(1, p * 22);
    const amount = pulse * (0.25 + 0.55 * strength) * (noise(beat) > 0.5 ? 1 : -1);
    small.setFromEuler(angle.set(amount * 0.35, amount * noise(beat + 0.3), amount * 0.8, 'YZX'));
    this.rig.twist(this.rig.find('neck_2'), small);
    small.setFromAxisAngle(noise(beat + 0.7) > 0.5 ? Y : Z, amount * 0.22);
    this.rig.twist(this.rig.find('spine_4'), small);
  }

  /** Steps on whatever lies on the floor: each foot finds its own height, and the body follows both. */
  private climb(toWorld: THREE.Matrix4, pile: Stride['pile'], dt: number): void {
    const { rig, legs, size } = this;
    let mean = 0;
    for (const leg of legs) {
      under.copy(rig.at[leg.foot]!).lerp(rig.at[leg.toes]!, 0.5).applyMatrix4(toWorld);
      const high = pile ? Math.min(HIGHEST, pile(under.x, under.z)) / size : 0;
      // Up quickly, so it doesn't walk through anything, and down with the step.
      leg.under += (high - leg.under) * (1 - Math.exp(-dt * (high > leg.under ? 16 : 7)));
      mean += leg.under / 2;
    }
    this.climbed += (mean - this.climbed) * (1 - Math.exp(-dt * 6));
    if (this.climbed < 1e-4) this.climbed = 0;
    else rig.raise(this.climbed);
  }

  /** Puts the feet on the floor, holds them there while they carry weight, and bends the legs to match. */
  private plantFeet({ dt, toWorld, footing, floor = true, pile }: Stride, longer: number): void {
    const { rig, pose } = this;
    toBody.setFromMatrix4(this.undo.copy(toWorld).invert());
    this.climb(toWorld, floor ? pile : undefined, dt);
    let short = 0;
    this.legs.forEach((leg, i) => {
      const goal = leg.goal.copy(rig.at[leg.foot]!);
      goal.z += (goal.z - rig.at[leg.thigh]!.z) * (longer - 1);
      // From here on the floor is where this foot finds it.
      goal.y += leg.under - this.climbed;
      const change = other.copy(goal).sub(rig.at[leg.foot]!);
      const heel = rig.point(leg.foot, leg.heel, points[0]!).add(change);
      const ball = rig.point(leg.foot, leg.ball, points[1]!).add(change);
      const tip = rig.point(leg.foot, leg.tip, points[2]!).add(change);
      const planted = pose.planted[i]!;
      const low = Math.min(heel.y, ball.y) - leg.under;
      // Never below the floor, and right on it while carrying weight. The toes may dip a little: they bend.
      leg.air += (1 - planted - leg.air) * (1 - Math.exp(-dt * 14));
      if (floor) goal.y += Math.max(-low * planted * footing, -low + leg.air * 0.02, leg.under - tip.y - 0.012);

      const pivot = heel.y < ball.y ? 0 : 1;
      heel.applyMatrix4(toWorld);
      ball.applyMatrix4(toWorld);
      const grip = planted > 0.5 && footing > 0.5;
      if (grip && !leg.fresh) {
        leg.hold.x -= points[pivot]!.x - leg.last[pivot]!.x;
        leg.hold.z -= points[pivot]!.z - leg.last[pivot]!.z;
        // A foot that would be left too far behind lets go.
        const far = leg.hold.length();
        const most = this.legLength * this.size * 0.42;
        if (far > most) leg.hold.multiplyScalar(most / far);
      } else {
        leg.hold.multiplyScalar(Math.exp(-dt * 9));
      }
      if (grip && leg.grip < 0.5 && !leg.fresh) this.onStep?.(i);
      leg.grip = grip ? 1 : 0;
      leg.last[0].copy(heel);
      leg.last[1].copy(ball);
      leg.fresh = false;
      goal.add(turned.copy(leg.hold).applyMatrix3(toBody));
      const reachable = (rig.lengthTo(leg.shin) + rig.lengthTo(leg.foot)) * 0.995;
      const hip = rig.at[leg.thigh]!;
      const flat = Math.hypot(goal.x - hip.x, goal.z - hip.z);
      const tall = Math.sqrt(Math.max(0, reachable * reachable - Math.min(flat, reachable) ** 2));
      short = Math.max(short, (hip.y - goal.y - tall) * Math.max(planted, 0.35) * footing);
    });
    // Sink a little when a step is longer than the legs.
    this.drop += (Math.max(0, short) - this.drop) * (1 - Math.exp(-dt * (short > this.drop ? 30 : 8)));
    if (this.drop > 1e-4) for (const at of rig.at) at.y -= this.drop;
    rig.shift.y -= this.drop;
    for (const leg of this.legs) {
      rig.reach(leg.thigh, leg.shin, leg.foot, leg.goal);
      rig.at[leg.toes]!.copy(rig.point(leg.foot, rig.rest[leg.toes]!, point));
    }
  }
}

const under = new THREE.Vector3();
/** How thick the body is around some of its joints. */
const RESTING = [['hips', 0.1], ['spine_3', 0.11], ['spine_5', 0.13], ['head', 0.09], ['shin_l', 0.06], ['shin_r', 0.06]] as const;

const eased = new THREE.Quaternion();
const point = new THREE.Vector3();
const other = new THREE.Vector3();
const turned = new THREE.Vector3();
const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const small = new THREE.Quaternion();
const angle = new THREE.Euler();
const toBody = new THREE.Matrix3();
