import * as THREE from 'three';
import { BREACH, HIVE, PLAYER, POISON } from '../config/tuning';
import type { Doing, Glob } from '../core/simulation';
import { smooth } from '../player/motion';
import { Foothold, aim, lean, noise, type Motion, type Stride } from './motion';
import type { Rig } from './rig';

const DEG = Math.PI / 180;
const ROUND = Math.PI * 2;
/** Share of a step that a hand spends on the floor. */
const PLANTED = 0.66;
/** Seconds a wave of steps takes to run once round the ring. */
const WAVE = 1.35;
/** How far the mass tips over towards where the wave is not. */
const TIPS = 6 * DEG;
/** The first bodies carry the mass, the others sit on top. */
const LOW = 6;
/** Height of the barricade where it holds on. */
const RAIL = 1.13;

/** Bone name endings of its bodies: '', '_2', ... '_10'. */
export const ENDS: readonly string[] = HIVE.turns.map((_, i) => (i === 0 ? '' : `_${i + 1}`));

interface Arm {
  readonly bones: readonly [upper: number, lower: number, hand: number];
  /** Where the hand rests, where the elbow points, and which way fingers and palm look. All on the resting model. */
  readonly rest: THREE.Vector3;
  readonly pole: THREE.Vector3;
  readonly fingers: THREE.Vector3;
  readonly palm: THREE.Vector3;
  /** 1 is its own left. */
  readonly side: 1 | -1;
  readonly own: number;
  readonly long: number;
  /** Null for arms that never touch the floor. */
  readonly hold: Foothold | null;
}

interface Body {
  readonly chest: number;
  readonly neck: number;
  readonly head: number;
  readonly jaw: number;
  /** Which way it looks in the ring, as an angle, as a direction, and as a turn there and back. */
  readonly angle: number;
  readonly out: THREE.Vector3;
  readonly to: THREE.Quaternion;
  readonly back: THREE.Quaternion;
  readonly low: boolean;
  readonly own: number;
  readonly arms: readonly Arm[];
  /** Where its head is turned, to look at you. */
  yaw: number;
  pitch: number;
  /** 0 alive, 1 hanging from the others. */
  down: number;
  /** The lump it is throwing, the arm that throws it, and for how long it has been at it. */
  toss: { id: number; arm: Arm; time: number } | null;
}

/** What the rules say it is busy with. */
export interface Task {
  readonly doing: Doing;
  readonly globs: readonly Glob[];
}

/**
 * Ten bodies grown together in a ring. Six walk on their hands, one after the other, so the mass rolls over the floor
 * like a plate that is about to stop spinning. The four on top claw at the air, and all of them throw.
 */
export class Hive implements Motion {
  onStep: ((limb: number) => void) | null = null;
  task: Task = { doing: { name: 'walking' }, globs: [] };
  /** How far each mouth is open, in radians. */
  readonly mouths: number[] = ENDS.map(() => 0.2);
  /** Seconds since its last body died. */
  private dying: number | null = null;
  /** It has burst, and lies on the floor. */
  private burst = false;
  private readonly limp = new Set<number>();
  private readonly gone = new Set<number>();
  private readonly root: number;
  private readonly bodies: readonly Body[];
  private time: number;
  /** Where the wave is now: the side of the ring that is lifted, as an angle in the station. */
  private wave: number;
  private readonly was = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private yaw = 0;
  private spin = 0;
  private fresh = true;
  /** How far it sags to the side where it has lost its arms. */
  private readonly sag = new THREE.Vector3();
  private sunk = 0;
  /** Everyone jerks when one of them is hit: how hard the blow still is, and how far they have given way. */
  private blow = 0;
  private jerk = 0;

  constructor(private readonly rig: Rig, private readonly size: number, random: () => number) {
    this.root = rig.find('hips');
    this.time = random() * 50;
    this.wave = random() * ROUND;
    this.bodies = ENDS.map((end, i): Body => {
      const angle = HIVE.turns[i]!;
      const to = new THREE.Quaternion().setFromAxisAngle(UP, angle);
      const low = i < LOW;
      const arms = (['l', 'r'] as const).map((s, k): Arm => {
        const bones = [`arm_${s}${end}`, `forearm_${s}${end}`, `hand_${s}${end}`].map((n) => rig.find(n)) as unknown as Arm['bones'];
        const [a, b, c] = bones.map((bone) => rig.rest[bone]!) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
        const side = s === 'l' ? 1 : -1;
        // As they were posed in the model: flat on the floor, or reaching out.
        const fingers = low ? new THREE.Vector3(0.35 * side, -0.12, 1) : new THREE.Vector3(0.15 * side, 0.15, 1);
        const palm = low ? new THREE.Vector3(0, -1, -0.05) : new THREE.Vector3(-0.2 * side, -1, 0.15);
        return {
          bones, side, own: (i * 2 + k) * 1.7, rest: c, pole: b.clone().sub(a.clone().add(c).multiplyScalar(0.5)), long: rig.lengthTo(bones[1]) + rig.lengthTo(bones[2]),
          fingers: fingers.normalize().applyQuaternion(to), palm: palm.normalize().applyQuaternion(to), hold: low ? new Foothold() : null,
        };
      });
      return {
        chest: rig.find(`chest${end}`), neck: rig.find(`neck${end}`), head: rig.find(`head${end}`), jaw: rig.find(`jaw${end}`),
        angle, to, back: to.clone().invert(), out: new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)), low, own: i * 2.32, arms, yaw: 0, pitch: 0, down: 0, toss: null,
      };
    });
    for (const end of ENDS) for (const name of ['jaw', 'eye_l', 'eye_r', 'word']) rig.follow(name + end);
  }

  restart(): void {
    this.fresh = true;
    for (const { arms } of this.bodies) for (const { hold } of arms) hold?.restart();
  }

  /** This body dies. `whole` when all of it is torn out of the ring, and not just its head. */
  lose(body: number, whole: boolean): void {
    this.limp.add(body);
    if (whole) this.gone.add(body);
    this.blow = 1.25;
  }

  /** The last one is dead. Everything it is made of seizes up, until it bursts. */
  die(): void {
    this.dying ??= 0;
  }

  /** What is left of it falls on the floor. */
  drop(): void {
    this.die();
    this.burst = true;
  }

  /** Which way a head looks in the ring. */
  turnOf(head: number): { readonly to: THREE.Quaternion; readonly back: THREE.Quaternion } {
    return this.bodies[head]!;
  }

  /** The hand of this body that throws, in the zombie's own space. Null when it holds nothing. */
  throwing(head: number, out: THREE.Vector3): THREE.Vector3 | null {
    const { toss } = this.bodies[head]!;
    if (!toss) return null;
    const [, lower, hand] = toss.arm.bones;
    const at = this.rig.at[hand]!;
    return out.copy(at).sub(this.rig.at[lower]!).normalize().multiplyScalar(0.11).add(at);
  }

  /** The middle of its open mouth, in the zombie's own space, and which way it looks. */
  mouthOf(head: number, out: THREE.Vector3, way: THREE.Vector3): void {
    const { rig } = this;
    const { head: bone, jaw, out: ahead } = this.bodies[head]!;
    way.copy(ahead).applyQuaternion(rig.turn[bone]!);
    out.copy(rig.at[jaw]!).addScaledVector(way, 0.09).addScaledVector(other.copy(UP).applyQuaternion(rig.turn[bone]!), -0.03);
  }

  update({ dt, toWorld, eye, footing }: Stride): void {
    const { rig, root, task } = this;
    const { doing } = task;
    this.time += dt;
    this.measure(toWorld, dt);
    if (this.dying !== null) this.dying += dt;
    this.blow *= Math.exp(-dt * 4.5);
    this.jerk += (this.blow - this.jerk) * (1 - Math.exp(-dt * 26));
    toBody.copy(toWorld).invert();
    look.copy(eye).applyMatrix4(toBody);
    const { yaw } = this;
    // Angles in the station, seen from its own space.
    const front = Math.atan2(look.x, look.z);
    const alive = this.dying === null;
    const rears = doing.name === 'breaching' ? smooth(0, 0.55, doing.time) : doing.name === 'drowning' ? 1 - smooth(0, BREACH.leap * 0.55, doing.time) : 0;
    const falls = doing.name === 'drowning' ? smooth(BREACH.leap * 0.4, BREACH.leap * 1.2, doing.time) : 0;
    const seized = alive ? 0 : smooth(0, 0.08, this.dying!);

    // 1. The mass: tipped away from the side that is lifted, sagging where nobody carries it any more.
    this.wave = wrap(this.wave + (dt * ROUND) / WAVE);
    const lifted = this.wave - yaw;
    const calm = (1 - rears) * (1 - falls);
    tip(rig.turn[root]!, lifted, -TIPS * calm * (alive ? 1 : 0.3));
    this.lean(dt);
    rig.turn[root]!.premultiply(tip(turn, Math.atan2(this.sag.x, this.sag.z), this.sag.length() * 15 * DEG));
    const reels = doing.name === 'reeling' ? smooth(0, 0.12, doing.time) * smooth(doing.lasts, doing.lasts * 0.35, doing.time) : 0;
    const heave = Math.sin(this.time * 5.4) * 0.5 + 0.5;
    const tilt = -34 * rears * (1 + 0.1 * Math.sin(this.time * 9)) - 11 * reels - 7 * this.jerk + 46 * falls + 5 * falls * this.retching(doing);
    rig.turn[root]!.premultiply(tip(turn, front, tilt * DEG));
    const shiver = seized + 0.35 * rears + 0.5 * this.jerk;
    rig.turn[root]!.premultiply(lean(turn, shiver * 0.03 * Math.sin(this.time * 71), shiver * 0.03 * Math.sin(this.time * 53 + 1)));
    rig.shift.set(0, 0.02 * heave * calm - 0.02 - this.sunk + 0.42 * rears, 0);
    if (doing.name === 'breaching') {
      // It draws back for a moment, and then it comes.
      const gathers = smooth(BREACH.rears - 0.5, BREACH.rears - 0.12, doing.time);
      rig.shift.addScaledVector(other.set(Math.sin(front), 0, Math.cos(front)), 0.22 * rears - 0.4 * gathers).y -= 0.2 * gathers;
    }
    if (doing.name === 'drowning') {
      const t = Math.min(1, doing.time / BREACH.leap);
      rig.shift.y += (0.62 * 4 * t * (1 - t) + 0.10 * falls) / this.size;
    }
    if (this.burst) rig.shift.y = -0.30;

    // 2. Each body sways by itself, and turns its head to you for as long as it can.
    for (const [i, body] of this.bodies.entries()) {
      const { back, low, own } = body;
      body.down += ((this.limp.has(i) ? 1 : 0) - body.down) * (1 - Math.exp(-dt * 6));
      const { down } = body;
      const live = (low ? 1 : 1.7) * (1 - down);
      const p = this.time * (1.25 + 0.07 * (i % 4)) + own;
      // Lifted by the wave when it comes past.
      const up = Math.cos(lifted - body.angle);
      const thrown = this.tossOf(i, body, dt);
      const ahead = Math.max(0, Math.cos(front - body.angle));
      const bend = 3 * live * Math.sin(p) - 3.5 * up * calm * (1 - down) + 14 * down + thrown.bend + (low ? -9 : 16) * falls * ahead * (1 - down) - 13 * rears * ahead * (1 - down) - 20 * seized * noise(own + 2);
      local(turn, body, lean(own_, bend * DEG, (2.6 * live * Math.sin(p * 1.3 + 1) + 6 * down * Math.sin(own * 5)) * DEG, (3.5 * live * Math.sin(p * 0.7 + 2) + thrown.twist - 5 * this.spin * (low ? 0.4 : 1)) * DEG));
      rig.turn[body.chest]!.multiplyQuaternions(rig.turn[root]!, turn);
      if (seized > 0) rig.turn[body.chest]!.premultiply(lean(turn, seized * 0.05 * Math.sin(this.time * 83 + own), seized * 0.05 * Math.sin(this.time * 67 + own * 2)));

      // Yours is the only face it wants to see. Those at the back look ahead until the ring has brought them round.
      const want = other.copy(look).sub(rig.at[body.head]!).applyQuaternion(back);
      const aside = Math.atan2(want.x, want.z);
      const sees = smooth(2.3, 1.7, Math.abs(aside)) * (1 - down) * (alive ? 1 : 0);
      const lag = 1 - Math.exp(-dt * (2.6 + 1.6 * noise(own) + 6 * falls));
      body.yaw += (THREE.MathUtils.clamp(aside, -1.15, 1.15) * sees - body.yaw) * lag;
      body.pitch += (THREE.MathUtils.clamp(Math.atan2(want.y, Math.hypot(want.x, want.z)), -0.95, 0.8) * sees - body.pitch) * lag;
      const swing = down * 6 * Math.sin(lifted - body.angle + 0.8);
      const nod = 4 * live * Math.sin(p * 1.2 + 1.4) + thrown.nod - 24 * rears * (1 - down) - 34 * seized;
      const roll = 5 * live * Math.sin(p * 0.9 + own) + 9 * falls * Math.sin(this.time * 7 + own) * (1 - down);
      local(turn, body, lean(own_, (nod * 0.4 + 34 * down + swing) * DEG - body.pitch * 0.4, (roll * 0.4 + 10 * down * Math.sin(own * 3)) * DEG, body.yaw * 0.45));
      rig.turn[body.neck]!.multiplyQuaternions(turn2.copy(rig.turn[body.chest]!).slerp(REST, 0.5 * (1 - down)), turn);
      local(turn, body, lean(own_, (nod + 62 * down + swing * 2) * DEG - body.pitch, (roll + 15 * down * Math.sin(own * 5)) * DEG, body.yaw));
      rig.turn[body.head]!.multiplyQuaternions(turn2.copy(rig.turn[body.chest]!).slerp(REST, 0.75 * (1 - down)), turn);

      const babble = 0.16 + 0.15 * Math.max(0, Math.sin(this.time * (1.7 + i * 0.13) + own));
      const mouth = down > 0.5 ? 0.6 : Math.max(babble + thrown.jaw, 0.95 * rears * (0.8 + 0.2 * Math.sin(this.time * 11 + own)), falls * (0.55 + 0.5 * this.retching(doing)), seized);
      this.mouths[i]! += (mouth - this.mouths[i]!) * (1 - Math.exp(-dt * 14));
      for (const { bones } of body.arms) for (const bone of bones) rig.turn[bone]!.copy(rig.turn[body.chest]!);
    }
    rig.place();

    // 3. Arms, once it is known where the shoulders are.
    for (const [i, body] of this.bodies.entries()) {
      if (this.gone.has(i)) continue;
      for (const arm of body.arms) this.moveArm(i, body, arm, { toWorld, front, rears, falls, seized, footing, doing });
    }
  }

  /** How fast it moves and turns now, in the station. */
  private measure(toWorld: THREE.Matrix4, dt: number): void {
    const { elements: m } = toWorld;
    const yaw = Math.atan2(m[8]!, m[10]!);
    other.setFromMatrixPosition(toWorld);
    if (this.fresh) {
      this.speed.set(0, 0, 0);
      this.spin = 0;
      this.fresh = false;
    } else if (dt > 0) {
      const ease = Math.min(1, dt * 8);
      this.speed.lerp(goal.copy(other).sub(this.was).divideScalar(dt).setY(0), ease);
      this.spin += (wrap(yaw - this.yaw) / dt - this.spin) * ease;
    }
    this.was.copy(other);
    this.yaw = yaw;
  }

  /** Where arms are missing, it sinks to that side. */
  private lean(dt: number): void {
    goal.set(0, 0, 0);
    let lost = 0;
    for (const i of this.limp) {
      if (i >= LOW) continue;
      lost++;
      goal.addScaledVector(this.bodies[i]!.out, 1 / 3);
    }
    const ease = 1 - Math.exp(-dt * 3);
    this.sag.lerp(goal, ease);
    this.sunk += (0.026 * lost - this.sunk) * ease;
  }

  /** All its mouths heave at the same time. From 0 to 1. */
  private retching(doing: Doing): number {
    return doing.name === 'drowning' ? heave(doing.time) : 0;
  }

  /** What throwing does to the rest of this body: it brings the lump up, leans back with it, and hurls it. In degrees. */
  private tossOf(i: number, body: Body, dt: number): { bend: number; twist: number; nod: number; jaw: number } {
    const glob = this.task.globs.find((g) => g.head === i);
    if (glob && !this.limp.has(i)) {
      // Whichever hand is free, or the one that is lifted anyway.
      if (body.toss?.id !== glob.id) body.toss = { id: glob.id, time: 0, arm: body.arms[glob.id % 2]! };
      body.toss.time = POISON.warning + POISON.travel - glob.timeLeft;
    } else if (body.toss) {
      body.toss.time += dt;
      if (body.toss.time > ENDS_THROW || this.limp.has(i)) body.toss = null;
    }
    if (!body.toss) return STILL;
    const { time, arm } = body.toss;
    const { warning } = POISON;
    const retches = smooth(0, 0.18, time) * smooth(0.62, 0.45, time);
    const back = smooth(0.45, warning - 0.2, time);
    const whips = smooth(warning - 0.2, warning + 0.02, time);
    const ends = smooth(ENDS_THROW, warning + 0.2, time);
    return {
      bend: (15 * retches - 17 * back * (1 - whips) + 21 * whips) * ends, twist: arm.side * (34 * whips - 30 * back * (1 - whips)) * ends,
      nod: (24 * retches - 12 * whips) * ends, jaw: 0.85 * retches + 0.4 * whips * ends,
    };
  }

  private moveArm(i: number, body: Body, arm: Arm, { toWorld, front, rears, falls, seized, footing, doing }: { toWorld: THREE.Matrix4; front: number; rears: number; falls: number; seized: number; footing: number; doing: Doing }): void {
    const { rig, time } = this;
    const [upper, lower, hand] = arm.bones;
    const { out, down, toss } = body;
    const start = rig.at[upper]!;
    const { long, side, own } = arm;
    const p = time * 1.9 + own;
    let bent = 0;
    pole.copy(arm.pole);
    if (arm.hold) {
      home.copy(arm.rest).applyMatrix4(toWorld);
      // Where its own turning and the way forwards take this hand during one round of the wave.
      const lasts = ROUND / Math.max(1, ROUND / WAVE - this.spin);
      const [dx, dz] = [home.x - this.was.x, home.z - this.was.z];
      ahead.set(this.speed.x + this.spin * dz, 0, this.speed.z - this.spin * dx).multiplyScalar(lasts);
      const turns = (this.wave - Math.atan2(dx, dz)) / ROUND + (1 + PLANTED) / 2;
      const cycle = turns - Math.floor(turns);
      if (footing > 0.5 && falls === 0) {
        if (arm.hold.update(cycle, PLANTED, home, ahead, 0.1 + 0.12 * Math.min(1, ahead.length())) && !this.limp.has(i) && !this.burst) this.onStep?.(i * 2 + (side > 0 ? 0 : 1));
        goal.copy(arm.hold.at).applyMatrix4(toBody);
      } else {
        arm.hold.restart();
        goal.copy(arm.rest).y += 0.1;
      }
      bent = 0.8 * arm.hold.lifted;
    } else {
      // Clawing at the air, and at you when you are near.
      goal.copy(arm.rest);
      goal.x += 0.08 * Math.sin(p);
      goal.y += 0.11 * Math.sin(p * 1.21 + 1.2);
      goal.z += 0.08 * Math.sin(p * 0.83);
      const near = 0.75 * smooth(7, 3, Math.hypot(look.x, look.z)) * Math.max(0, Math.cos(front - body.angle));
      other.copy(look).sub(start).setLength(long * (0.88 + 0.08 * Math.sin(p * 2.3))).add(start);
      goal.lerp(other, near);
    }
    let free = arm.hold ? 0 : 1;
    if (rears > 0 && doing.name !== 'drowning') {
      const facing = Math.cos(front - body.angle);
      if (body.low && facing > 0.25) {
        // The nearest hands take hold of the barricade, and shake it.
        other.set(this.was.x + (start.x * Math.cos(this.yaw) + start.z * Math.sin(this.yaw)) * this.size * 1.15 + side * 0.1, RAIL + 0.03 * Math.sin(p * 9), -0.16 + 0.05 * Math.sin(time * 23)).applyMatrix4(toBody);
        goal.lerp(other, rears);
        free = Math.max(free, 0.4 * rears);
      } else if (!body.low) {
        other.copy(start).addScaledVector(out, long * (0.35 + 0.15 * Math.sin(p * 3))).y += long * (0.82 + 0.1 * Math.sin(p * 4.1));
        goal.lerp(other, rears);
      }
    }
    if (falls > 0) {
      // Down on both sides of you, and into your face.
      const across = Math.sin(front - body.angle);
      if (body.low) other.set(this.was.x + side * 0.12 - across * 0.95, PLAYER.walkwayHeight + 0.05, this.was.z + 0.62 * Math.cos(front - body.angle)).applyMatrix4(toBody);
      else other.copy(look).sub(start).setLength(long * (0.62 + 0.12 * Math.sin(p * 3.1))).add(start).addScaledVector(side3.set(Math.cos(body.angle), 0, -Math.sin(body.angle)), side * 0.26);
      goal.lerp(other, falls);
      free = Math.max(free, falls * (body.low ? 0 : 1));
    }
    if (toss?.arm === arm) {
      free = Math.max(free, this.hurl(toss.time, body, arm, start));
      bent = 0;
    }
    if (down > 0) {
      // Dead arms: on the floor they are dragged along, higher up they hang.
      if (body.low) other.copy(arm.rest).addScaledVector(out, -0.12).setY(0.05 / this.size);
      else other.copy(start).addScaledVector(out, 0.3).y -= long * 0.9;
      goal.lerp(other, down);
      pole.lerp(other.copy(out).setY(-0.6), down);
      free *= 1 - down;
      bent *= 1 - down;
    }
    if (seized > 0) {
      other.copy(start).addScaledVector(out, long * 0.75).addScaledVector(side3.set(Math.cos(body.angle), 0, -Math.sin(body.angle)), side * long * 0.45).y += long * (0.35 + 0.1 * Math.sin(time * 60 + own));
      goal.lerp(other, seized * 0.8 * (1 - down));
      free = Math.max(free, seized * (1 - down));
    }
    rig.reach(upper, lower, hand, goal, pole);
    const turned = rig.turn[hand]!;
    if (bent > 0) turned.premultiply(tip(turn, body.angle, bent));
    if (free < 0.01) return;
    along.copy(rig.at[hand]!).sub(rig.at[lower]!).normalize().y += 0.18;
    turned.slerp(aim(arm.fingers, arm.palm, along, palm.copy(out).multiplyScalar(0.5).setY(-1), turn), free * 0.85);
  }

  /** The arm brings a lump up from the mouth, back over the shoulder, and hurls it at you. Returns how much it counts. */
  private hurl(time: number, body: Body, arm: Arm, start: THREE.Vector3): number {
    const { rig } = this;
    const { warning } = POISON;
    const { long, side } = arm;
    const share = smooth(0, 0.22, time) * smooth(ENDS_THROW, warning + 0.2, time);
    side3.set(Math.cos(body.angle), 0, -Math.sin(body.angle));
    // At the mouth.
    other.copy(rig.at[body.jaw]!).addScaledVector(body.out, 0.15).addScaledVector(side3, side * 0.03).y -= 0.05;
    // Back over the shoulder.
    const raised = smooth(0.42, warning - 0.18, time);
    other.lerp(point.copy(start).addScaledVector(side3, side * long * 0.42).addScaledVector(body.out, -long * 0.3).setY(start.y + long * 0.84), raised);
    // Forwards, towards you, and on downwards with what is left of the swing.
    const whips = smooth(warning - 0.16, warning + 0.01, time);
    point.copy(look).sub(start).normalize();
    point.y += 0.25 - 0.9 * smooth(warning, warning + 0.3, time);
    other.lerp(point.normalize().multiplyScalar(long * 0.97).add(start), whips);
    goal.lerp(other, share);
    pole.lerp(point.copy(side3).multiplyScalar(side * 0.8).setY(0.25), share);
    return share;
  }
}

/** When the arm is back where it was, in seconds since the throw began. */
const ENDS_THROW = POISON.warning + 0.75;
const STILL = { bend: 0, twist: 0, nod: 0, jaw: 0 } as const;
const UP = new THREE.Vector3(0, 1, 0);
const REST = new THREE.Quaternion();

/** How hard they vomit at this moment of your death, from 0 to 1. It comes in gushes. */
export function heave(time: number): number {
  const t = (time - BREACH.vomits) / BREACH.heaves;
  return t < 0 || t > 3.1 ? 0 : 0.25 + 0.75 * Math.max(0, Math.sin((t - Math.floor(t)) * Math.PI * 1.25)) ** 0.7;
}

const wrap = (angle: number): number => angle - Math.round(angle / ROUND) * ROUND;

/** Leaning over by `by`, towards the side at this angle. */
const tip = (out: THREE.Quaternion, angle: number, by: number): THREE.Quaternion => out.setFromAxisAngle(axis.set(Math.cos(angle), 0, -Math.sin(angle)), by);

/** A turn as this body sees it, wherever in the ring it looks. */
const local = (out: THREE.Quaternion, { to, back }: Body, own: THREE.Quaternion): THREE.Quaternion => out.copy(to).multiply(own).multiply(back);

const axis = new THREE.Vector3();
const other = new THREE.Vector3();
const point = new THREE.Vector3();
const side3 = new THREE.Vector3();
const palm = new THREE.Vector3();
const along = new THREE.Vector3();
const own_ = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const turn2 = new THREE.Quaternion();
const toBody = new THREE.Matrix4();
const look = new THREE.Vector3();
const ahead = new THREE.Vector3();
const home = new THREE.Vector3();
const goal = new THREE.Vector3();
const pole = new THREE.Vector3();
