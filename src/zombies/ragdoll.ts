import * as THREE from 'three';
import { EXPRESS, PILLARS, PLATFORM, TRACK, groundAt } from '../config/tuning';
import { aim } from './motion';
import type { Rig } from './rig';
import { Stagger } from './stagger';

/** A ball in the station that a falling body can land on: part of another body. */
export interface Ball {
  readonly at: THREE.Vector3;
  readonly radius: number;
}

/** How a zombie falls. Times in seconds, speeds in metres per second. */
export interface Fall {
  /** How long the muscles hold on: left leg, right leg, back, arms and neck. */
  readonly legs: readonly [number, number];
  readonly back: number;
  readonly arms: number;
  readonly neck: number;
  /** A muscle does not let go at once: it takes this long to give way. Usually 0.5. */
  readonly yields?: number;
  /** Pushes: when, which part, and which way. x is to its left, y up, z towards where it faces. */
  readonly pushes: readonly (readonly [at: number, part: PartName, x: number, y: number, z: number])[];
  /** Nothing goes up faster than this, in metres per second. */
  readonly rises?: number;
  /** How well it grips the floor. Usually 0.85; less makes it slide on. */
  readonly grip?: number;
  /** Its feet are already off the floor, however long its legs hold. */
  readonly trips?: boolean;
  /** The shaking ground throws it off the platform, against the train: see Stagger. */
  readonly leaves?: boolean;
}

/** The train on the free track, for a body that it can reach. */
export interface Passing {
  /** Where its front is along the track, in the station's coordinates. Null while it hasn't set out. */
  readonly nose: number | null;
  /** Seconds until its middle gets to where the body is. */
  readonly eta: number;
}

/** A part of a body that falls by itself: an arm, or one of The Hive's bodies. */
export interface Limb {
  /** What the bones of this part are called, for each of the usual names. Null for what it does not have. */
  bone(usual: string): string | null;
  /** Everything else on the skeleton goes along with this bone. */
  readonly follows: string;
}

type Side = 'l' | 'r';
type Joint = 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle' | 'toes';
export type PartName = 'hips' | 'belly' | 'chest' | 'neck' | 'skull' | 'face' | 'tail' | 'tip' | `${Joint}_${Side}`;

export interface Part {
  readonly name: PartName;
  readonly bone: number;
  /** Where it is on the resting body. */
  readonly rest: THREE.Vector3;
  readonly radius: number;
  /** How easily it moves: 1 divided by its weight. */
  readonly light: number;
  readonly at: THREE.Vector3;
  readonly last: THREE.Vector3;
}

/** Keeps two parts between two distances. */
interface Link {
  readonly a: Part;
  readonly b: Part;
  readonly least: number;
  readonly most: number;
  /** Seconds a muscle holds on, and how long it takes to give way after that. Infinity for bones. */
  readonly holds: number;
  readonly yields: number;
}

/** Bone, place away from its joint, thickness and weight of each part. */
const PARTS: readonly (readonly [PartName, bone: string, dx: number, dy: number, dz: number, radius: number, weight: number])[] = [
  ['hips', 'hips', 0, 0, 0, 0.11, 5], ['belly', 'spine_3', 0, 0, 0, 0.115, 4], ['chest', 'spine_5', 0, 0, 0, 0.125, 5], ['neck', 'neck_1', 0, 0, 0, 0.065, 2],
  ['skull', 'head', 0, 0.11, 0, 0.092, 2.4], ['face', 'word', 0, -0.02, 0, 0.045, 0.6], ['tail', 'tail_2', 0, 0, 0, 0.08, 2], ['tip', 'tail_4', 0, 0, 0, 0.06, 1],
  ...(['l', 'r'] as const).flatMap((s) => {
    const side = s === 'l' ? 1 : -1;
    return [
      [`shoulder_${s}`, `arm_${s}`, 0, 0, 0, 0.075, 2], [`elbow_${s}`, `forearm_${s}`, 0, 0, 0, 0.045, 1], [`wrist_${s}`, `hand_${s}`, 0, 0, 0, 0.038, 0.7],
      [`hip_${s}`, `thigh_${s}`, 0, 0, 0, 0.1, 3], [`knee_${s}`, `shin_${s}`, 0, 0, 0, 0.062, 1.6], [`ankle_${s}`, `foot_${s}`, 0, 0, 0, 0.055, 1], [`toes_${s}`, `toes_${s}`, 0, 0, 0, 0.026, 0.5],
      // Someone without legs still has a left and a right.
      [`hip_${s}`, 'hips', side * 0.09, -0.02, 0, 0.09, 2],
    ] as const;
  }),
];

const STEP = 1 / 120;
/** What a body keeps of its speed from step to step, while it is shaken. */
const HANGING = Math.exp(-STEP * 0.8);
const TURNS = 7;
/** Extra balls between two parts, so nothing falls through an arm or a leg. */
const BETWEEN: readonly (readonly [PartName, PartName])[] = [['hip_l', 'knee_l'], ['hip_r', 'knee_r'], ['knee_l', 'ankle_l'], ['knee_r', 'ankle_r'], ['shoulder_l', 'elbow_l'], ['shoulder_r', 'elbow_r'], ['hips', 'belly'], ['tail', 'hips']];
/** The side of the barricade that faces the zombies, how thick it is, and its height. */
const BARRICADE = { z: -0.16, back: 0.45, height: 1.02 } as const;

/** Where a body can go, for someone who died at x. */
interface Room {
  readonly left: number;
  readonly right: number;
  /** It can fall off the platform here. */
  readonly edge?: true;
  floor(x: number): number;
}

/** How well a body usually grips the wet floor. */
const GRIP = 0.85;
/** Height of the water between the rails. */
export const WATER = TRACK.water;
/** What pulls at someone who hangs on the train, in metres per second squared. */
const WIND = 55;
/** The parts of it that are stuck on its front, and where, seen from its chest. */
const HOOKED: readonly (readonly [PartName, number, number, number])[] = [['chest', 0, 0, 0], ['belly', -0.06, -0.2, 0.02]];
/** The side of the train that passes the platform, and how high its floor and its roof are. */
export const SIDE = TRACK.free + EXPRESS.half;
const ROOF = 2.95;
/** Seconds the side of the train takes to tear a body along at its own speed. */
const TEARS = 0.1;
/** How high the chest of someone hangs on it. */
const HANGS = 1.28;
/** The tunnel of the free track: from where on, and its right wall. */
const BORE = { from: -27, right: -5.27 } as const;
/** How far bodies move out of each other at once, in metres. */
const SEPARATES = 0.006;
const flat = () => 0;
/** How far left a body gets on the free track, and where the floor of the wreck ends. */
const TRACK_ENDS = TRACK.free - EXPRESS.half - 0.4;
const WRECK_ENDS = TRACK.wreck + EXPRESS.half + 0.05;
/** `height` is that of the floor it stood on. */
function roomFor(x: number, height: number, leaves = false): Room {
  if (leaves) return { left: TRACK_ENDS, right: PLATFORM.right, edge: true, floor: groundAt };
  // Beside the platform: in the ditch, or on the stones.
  if (height < -0.3) return { left: TRACK_ENDS, right: PLATFORM.left, floor: groundAt };
  // On the rubble of the stairs, which slopes down to the platform.
  if (x > PLATFORM.right - 0.2) return { left: PLATFORM.left, right: 7.4, floor: (at) => 0.95 * Math.min(1, Math.max(0, (at - 4.95) / 1.2)) };
  // In the wreck, or on the way up to the platform.
  if (x < WRECK_ENDS) return { left: TRACK.wreck - EXPRESS.half + 0.1, right: PLATFORM.right, floor: (at) => (at < WRECK_ENDS ? 0 : groundAt(at)) };
  if (x < PLATFORM.left) return { left: TRACK_ENDS, right: PLATFORM.right, edge: true, floor: groundAt };
  return { left: PLATFORM.left, right: PLATFORM.right, floor: flat };
}

/** A body without life: weights joined by bones, that fall, fold, slide and come to rest on whatever lies there. */
export class Ragdoll {
  /** True once it lies still. */
  still = false;
  time = 0;
  /** What others can land and walk on. */
  readonly balls: readonly Ball[];
  private readonly parts: readonly Part[];
  private readonly named = new Map<PartName, Part>();
  private readonly links: Link[] = [];
  private readonly between: readonly { ball: { at: THREE.Vector3; radius: number }; a: Part; b: Part }[];
  /** How each bone was turned besides what its joints tell, at the moment of death. */
  private readonly twist: THREE.Quaternion[];
  private readonly first: THREE.Quaternion[];
  private left = 0;
  private next = 0;
  private calmFor = 0;
  private twitches: number;
  private readonly undo = new THREE.Matrix4();
  private readonly room: Room;
  /** It lies still for good after this time. */
  private until = 7;
  /** What the rest hangs on: the hips, or the highest of these that is left. */
  private readonly anchor: Part;
  /** Whether it still has the parts that show how its hips, its chest and its head are turned. */
  private readonly has: { readonly low: boolean; readonly high: boolean; readonly head: boolean };
  private readonly limb: { readonly bone: Limb['bone']; readonly follows: number; readonly driven: Set<number> } | null;

  /**
   * `speed` is how fast it was walking, along `facing`, `height` that of the floor it stood on, and `bulk` how thick it is.
   * `without` lists what has come off already. `limb` is set when only a part of a body falls.
   */
  constructor(private readonly rig: Rig, toWorld: THREE.Matrix4, private readonly fall: Fall, speed: number, private readonly facing: number, height: number, bulk: number, private readonly random: () => number, { without, limb }: { without?: ReadonlySet<PartName>; limb?: Limb } = {}) {
    const size = Math.cbrt(Math.abs(toWorld.determinant()));
    this.limb = limb ? { bone: (usual) => limb.bone(usual), follows: rig.find(limb.follows), driven: new Set() } : null;
    const called = (usual: string) => (limb ? limb.bone(usual) : usual);
    this.parts = PARTS.filter(([name, usual]) => {
      const bone = called(usual);
      return !without?.has(name) && bone !== null && rig.has(bone) && !(usual === 'hips' && name !== 'hips' && rig.has(`thigh_${name.slice(-1)}`));
    }).map(([name, usual, dx, dy, dz, thick, weight]) => {
      const bone = rig.find(called(usual)!);
      const rest = rig.rest[bone]!.clone().add(offset.set(dx, dy, dz));
      const at = rig.point(bone, rest, new THREE.Vector3()).applyMatrix4(toWorld);
      const part: Part = { name, bone, rest, at, last: at.clone(), radius: thick * size * bulk, light: 1 / weight };
      this.named.set(name, part);
      return part;
    });
    const whole = (...names: PartName[]) => names.every((name) => this.named.has(name));
    this.has = { low: whole('hip_l', 'hip_r', 'hips', 'belly'), high: whole('shoulder_l', 'shoulder_r', 'chest', 'neck'), head: whole('neck', 'skull', 'face') };
    this.anchor = this.named.get('hips') ?? this.named.get('chest') ?? this.parts[0]!;
    this.room = roomFor(this.anchor.at.x, height, fall.leaves);
    this.join();
    this.first = rig.turn.map((q) => q.clone());
    this.twist = rig.turn.map(() => new THREE.Quaternion());
    this.undo.copy(toWorld).invert();
    this.turnBones();
    // What the joints alone don't know, such as which way a palm was turned.
    rig.turn.forEach((turn, i) => this.twist[i]!.copy(turn).invert().multiply(this.first[i]!));
    const forward = offset.set(Math.sin(facing), 0, Math.cos(facing)).multiplyScalar(speed * STEP);
    // Feet on the floor don't slide along.
    for (const part of this.parts) if (part.at.y > 0.35) part.last.sub(forward);
    this.twitches = random() < 0.6 ? 1 + Math.floor(random() * 3) : 0;
    this.between = BETWEEN.flatMap(([a, b]) => {
      const [from, to] = [this.named.get(a), this.named.get(b)];
      return from && to ? [{ ball: { at: new THREE.Vector3(), radius: (from.radius + to.radius) / 2 }, a: from, b: to }] : [];
    });
    this.balls = [...this.parts.filter((p) => p.name !== 'face' && !p.name.startsWith('toes')), ...this.between.map((x) => x.ball)];
    this.fill();
  }

  /** The part that the rest hangs on: where it is now in the station, and how high on the resting body. */
  get middle(): { readonly at: THREE.Vector3; readonly height: number } {
    return { at: this.anchor.at, height: this.rig.rest[this.anchor.bone]!.y };
  }

  /** Where a part is now, in the station. */
  part(name: PartName): THREE.Vector3 | undefined {
    return this.named.get(name)?.at;
  }

  /** What it lies on has moved. */
  wake(): void {
    this.still = false;
    this.calmFor = 0;
    this.until = this.time + 3;
  }

  /** Something tears it away at this speed, in the station. Some parts go sooner than others. */
  fling(speed: THREE.Vector3): void {
    this.wake();
    for (const { at, last } of this.parts) last.copy(at).addScaledVector(speed, -STEP * (0.82 + 0.3 * this.random()));
  }

  /** Set while the shaking ground drives it towards the track. */
  stagger: Stagger | null = null;

  /** What lies in the way of the `train` is carried along on its front. Someone tall is struck by its side instead. */
  update(dt: number, others: readonly Ball[], train: Passing | null = null): void {
    if (train && this.fall.leaves && !this.stagger && !this.caught) {
      this.wake();
      this.stagger = new Stagger(this.named, this.facing, STEP, this.random);
    }
    if (this.still && (train?.nose ?? null) === null) return;
    // A slow computer drops time instead of falling behind.
    this.left = Math.min(this.left + dt, 0.05);
    for (; this.left >= STEP; this.left -= STEP) {
      const ago = this.left - STEP;
      this.front = train === null || train.nose === null ? null : train.nose + EXPRESS.speed * ago;
      this.eta = train === null ? 0 : train.eta + ago;
      this.step(others);
    }
    this.fill();
  }

  /** The front of the train at this moment, and seconds until its middle is here. */
  private front: number | null = null;
  private eta = 0;
  /** It hangs on the front of the train, with its chest at this place. */
  carried: { readonly x: number; readonly y: number } | null = null;
  /** The side of the train has caught it: how long ago, and how far behind the front that was. */
  caught: { time: number; behind: number; readonly low: number; readonly out: readonly [chest: number, hips: number] } | null = null;

  /** Someone who is thrown against the passing train. The first touch tears him along. */
  private meetSide(front: number): void {
    const end = front + EXPRESS.carriages * EXPRESS.long - 0.6;
    for (const { at, last, radius } of this.parts) {
      if (at.x > SIDE + radius || at.y > ROOF || at.z < front || at.z > end) continue;
      if (!this.caught && this.eta < 0.05) this.catch(front);
      // Nobody gets into it.
      last.x = Math.min(last.x, SIDE + radius) + 0.012 * this.random();
      at.x = SIDE + radius;
    }
    // Whoever is late is caught all the same: the wind beside a train pulls everything in.
    if (!this.caught && this.eta < -0.05) this.catch(front);
  }

  private catch(front: number): void {
    const chest = this.named.get('chest') ?? this.anchor;
    const out = (at: THREE.Vector3) => Math.max(0, at.x - SIDE - 0.15);
    this.caught = { time: 0, behind: chest.at.z - front, low: chest.at.y, out: [out(chest.at), out(this.anchor.at)] };
    this.stagger = null;
    this.wake();
    // The blow comes from the right and from below, and turns him over.
    for (const { at, last } of this.parts) {
      last.x -= STEP * (0.6 + 1.6 * this.random());
      last.y -= STEP * (0.4 + 1.9 * this.random());
      last.z += STEP * 9 * (0.5 + Math.min(1, at.y / 2));
    }
  }

  /** Torn along: its chest sticks to the side of the train, and the wind pulls at the rest. */
  private tear(front: number): void {
    const { caught } = this;
    if (!caught) return;
    const { half, speed } = EXPRESS;
    // Until it is as fast as the train, that slides on underneath it.
    const share = Math.min(1, caught.time / TEARS);
    const slides = share < 1 ? speed * STEP * (1 - share) : 0;
    caught.behind += slides / TURNS;
    const high = caught.low + (HANGS - caught.low) * Math.min(1, caught.time / 0.35) + 0.07 * Math.sin(caught.time * 31);
    const chest = this.named.get('chest') ?? this.anchor;
    const z = front + caught.behind;
    // His shoulders are torn away first, and his legs swing after them.
    for (const [i, part, dy, dz, firm] of [[0, chest, 0, 0, 0.5], [1, this.named.get('hips'), -0.3, 0.32, 0.04 + 0.08 * Math.min(1, caught.time / 0.2)]] as const) {
      if (!part) continue;
      const bounce = 0.05 + 0.09 * Math.abs(Math.sin(caught.time * 23 + dz * 4)) * Math.exp(-caught.time * 2.5) + caught.out[i] * Math.max(0, 1 - caught.time / (0.1 + 0.16 * i));
      part.at.lerp(moved.set(TRACK.free + half + part.radius + bounce, high + dy, z + dz), firm);
    }
  }

  /** The train runs into it. From then on it hangs on the corner of the front, with the wind pulling at its arms and legs. */
  private ram(front: number): void {
    const { half, speed } = EXPRESS;
    const side = TRACK.free + half;
    const along = -speed * STEP;
    for (const part of this.parts) {
      const { at, last, radius } = part;
      const deep = at.z - (front - radius);
      if (deep <= 0 || at.x > side + radius || at.x < TRACK.free - half - radius || at.y > 3) continue;
      if (!this.carried) {
        this.carried = { x: side - 0.1 - 0.5 * this.random(), y: 0.85 + 0.35 * this.random() };
        this.wake();
        for (const other of this.parts) {
          other.last.copy(other.at).z -= along * (0.9 + 0.1 * this.random());
          other.last.y -= STEP * 2.5 * this.random();
          other.last.x -= STEP * 2 * this.random();
        }
      }
      if (deep < 0.7) {
        at.z -= deep;
        last.z = at.z - along;
      } else {
        // It has slipped round the corner and is dragged along the side.
        at.x = side + radius;
        last.z += (at.z - along - last.z) * 0.12;
      }
    }
    if (!this.carried) return;
    for (const [name, x, y, z] of HOOKED) {
      const part = this.named.get(name);
      if (!part) continue;
      part.at.lerp(moved.set(this.carried.x + x, this.carried.y + y, front - part.radius + z), 0.2);
      part.last.z = part.at.z - along;
    }
  }

  private step(others: readonly Ball[]): void {
    const { fall, parts, links } = this;
    this.time += STEP;
    const { time } = this;
    while (this.next < fall.pushes.length && fall.pushes[this.next]![0] <= time) {
      const [, name, x, y, z] = fall.pushes[this.next++]!;
      this.push(name, x, y, z);
    }
    if (this.twitches > 0 && time > 1.5 && this.random() < STEP * 1.2) {
      // The last nerves.
      this.twitches--;
      const limb = (['wrist', 'elbow', 'knee', 'ankle'] as const)[Math.floor(this.random() * 4)]!;
      this.push(`${limb}_${this.random() < 0.5 ? 'l' : 'r'}`, (this.random() - 0.5) * 1.2, 0.9, (this.random() - 0.5) * 1.2);
    }
    // It loses its speed slowly at first, and settles for good after a while.
    const keep = Math.exp(-STEP * (time < 1.6 ? 0.35 : 0.35 + (time - 1.6) * 2.4));
    let fastest = 0;
    // As long as the legs hold, the feet stand on the floor.
    const stands = fall.trips ? 0 : 25 * Math.max(0, 1 - time / (Math.max(...fall.legs) + 0.2));
    for (const s of ['l', 'r'] as const) for (const name of [`ankle_${s}`, `toes_${s}`] as const) {
      const foot = this.named.get(name);
      if (foot) foot.at.y -= stands * STEP * STEP;
    }
    // Nothing dead jumps up again.
    const rises = Math.min(fall.rises ?? 4, time < 0.6 || this.stagger ? 4 : 1.3) * STEP;
    this.stagger?.update(this.eta);
    if (this.caught) this.caught.time += STEP;
    for (const { at, last } of parts) {
      moved.subVectors(at, last);
      if (this.caught) {
        // It is as fast as the train within a moment, and then hangs in a storm. The air beside the train pulls it in.
        moved.z += (-EXPRESS.speed * STEP - moved.z) * 0.13 * Math.min(1, this.caught.time / 0.03);
        moved.z += WIND * STEP * STEP * (1 + 0.6 * Math.sin(time * 23 + at.y * 9));
        moved.x += (-18 + 34 * Math.sin(time * 37 + at.z * 5)) * STEP * STEP;
        moved.y += 12 * Math.sin(time * 29 + at.z * 3) * STEP * STEP;
      } else if (this.carried) {
        // The air stands still, so it is a storm for whoever hangs on the train.
        moved.z += WIND * STEP * STEP * (1 + 0.6 * Math.sin(time * 23 + at.y * 9));
      } else {
        moved.multiplyScalar(this.stagger ? HANGING : at.y < WATER ? keep * 0.94 : keep);
        if (moved.y > rises) moved.y = rises;
      }
      last.copy(at);
      at.add(moved);
      at.y -= 9.8 * STEP * STEP;
    }
    for (let turn = 0; turn < TURNS; turn++) {
      for (const { a, b, least: shortest, most: longest, holds, yields } of links) {
        let [least, most, hold] = [shortest, longest, 1];
        if (holds !== Infinity) {
          const gone = (time - holds) / yields;
          if (gone >= 1) continue;
          hold = 0.35;
          if (gone > 0) {
            // It gives way slowly at first, then faster and faster.
            least *= 1 - gone ** 1.4;
            most *= 1 + gone;
          }
        }
        gap.subVectors(b.at, a.at);
        const far = gap.length();
        const wanted = far < least ? least : far > most ? most : far;
        if (wanted === far || far < 1e-6) continue;
        gap.multiplyScalar(((far - wanted) / far / (a.light + b.light)) * hold);
        a.at.addScaledVector(gap, a.light);
        b.at.addScaledVector(gap, -b.light);
      }
      this.bendKnees();
      this.collide(turn >= TURNS - 2 ? others : NONE);
      if (this.front !== null) {
        if (!fall.leaves) this.ram(this.front);
        else {
          this.meetSide(this.front);
          this.tear(this.front);
        }
      }
    }
    for (const { at, last } of parts) fastest = Math.max(fastest, at.distanceToSquared(last));
    this.calmFor = Math.sqrt(fastest) / STEP < 0.06 && this.twitches === 0 ? this.calmFor + STEP : 0;
    if (!this.stagger && !this.caught && (this.calmFor > 0.4 || time > this.until)) this.still = true;
  }

  private push(name: PartName, x: number, y: number, z: number): void {
    const part = this.named.get(name);
    if (!part) return;
    const [s, c] = [Math.sin(this.facing), Math.cos(this.facing)];
    part.last.x -= (x * c + z * s) * STEP;
    part.last.y -= y * STEP;
    part.last.z -= (z * c - x * s) * STEP;
  }

  private collide(others: readonly Ball[]): void {
    const { room } = this;
    const { grip = GRIP } = this.fall;
    for (const { at, last, radius } of this.parts) {
      // Someone on the way to the tracks slides down the edge of the platform.
      if (room.edge && at.y < -0.12 && at.x > PLATFORM.left - radius && at.x < PLATFORM.left + 0.4) at.x = PLATFORM.left - radius;
      const low = room.floor(at.x) + radius;
      if (at.y < low) {
        // The harder it presses on the floor, the less it slides.
        const slid = this.carried || this.caught ? 0 : Math.hypot(at.x - last.x, at.z - last.z);
        const held = slid < 1e-7 ? 0 : Math.min(1, ((low - at.y) * grip) / slid);
        at.y = low;
        at.x += (last.x - at.x) * held;
        at.z += (last.z - at.z) * held;
      }
      const over = at.z - BARRICADE.z + radius;
      const under = BARRICADE.height + radius - at.y;
      if (over > 0 && under > 0 && at.z < BARRICADE.back) {
        if (over < under) at.z -= over;
        else {
          // It hangs over the top and slides back off it.
          at.y += under;
          at.x += (last.x - at.x) * 0.1;
          at.z -= 5 * STEP * STEP;
        }
      }
      if (this.carried || this.caught) at.x = Math.min(at.z < BORE.from ? Math.max(SIDE + radius, BORE.right - radius) : at.y < 0.1 || this.carried ? PLATFORM.left - (this.caught ? radius : 0) : Infinity, at.x);
      at.x = Math.min(room.right - radius, Math.max(room.left + radius * 0.5, at.x));
      for (const { x, distance, halfSize } of PILLARS) {
        const [dx, dz] = [at.x - x, at.z + distance];
        const [ox, oz] = [halfSize + radius - Math.abs(dx), halfSize + radius - Math.abs(dz)];
        if (ox <= 0 || oz <= 0) continue;
        if (ox < oz) at.x += Math.sign(dx) * ox;
        else at.z += Math.sign(dz) * oz;
      }
      // High up a pile it rolls off instead of climbing further.
      const high = Math.min(1, Math.max(0, (at.y - 0.55) / 0.4));
      // And nobody who dies inside a pile is carried up on top of it.
      const lift = 1 - Math.min(1, Math.max(0, (at.y - 0.7) / 0.35));
      apart.set(0, 0, 0);
      let touches = 0;
      for (const ball of others) {
        const near = radius + ball.radius;
        const dy = at.y - ball.at.y;
        if (dy > near || dy < -near) continue;
        const [dx, dz] = [at.x - ball.at.x, at.z - ball.at.z];
        const far = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (far >= near || far < 1e-6) continue;
        const out = (near - far) / far;
        // Rather up than aside, so bodies come to lie on top of each other.
        apart.x += dx * out * 0.75;
        apart.y += Math.max(dy, 0.35 * far * (1 - high)) * out * (dy > 0 ? lift : 1);
        apart.z += dz * out * 0.75;
        touches++;
      }
      const push = apart.length();
      if (push < 1e-7) continue;
      // Bodies deep inside each other come apart slowly.
      if (push > SEPARATES) apart.multiplyScalar(SEPARATES / push);
      at.add(apart);
      // Being pushed apart stops a fall but never becomes speed, or a tight pile would explode.
      const away = offset.subVectors(at, last).dot(apart) / apart.lengthSq();
      if (away > 0) last.addScaledVector(apart, away);
      const held = 1 - (0.75 + 0.2 * high) ** Math.min(touches, 3);
      at.x += (last.x - at.x) * held;
      at.z += (last.z - at.z) * held;
    }
  }

  /** Knees only bend one way, and legs hardly go back at the hips. */
  private bendKnees(): void {
    const pelvis = this.sideOf('hip_l', 'hip_r', 'belly', ahead);
    if (!pelvis) return;
    for (const s of ['l', 'r'] as const) {
      const [hip, knee, ankle] = [this.named.get(`hip_${s}`), this.named.get(`knee_${s}`), this.named.get(`ankle_${s}`)];
      if (!hip || !knee || !ankle) return;
      const wrong = -moved.copy(knee.at).addScaledVector(hip.at, -0.5).addScaledVector(ankle.at, -0.5).dot(pelvis);
      if (wrong > 0) {
        knee.at.addScaledVector(pelvis, wrong * 0.4);
        ankle.at.addScaledVector(pelvis, -wrong * 0.4);
        hip.at.addScaledVector(pelvis, -wrong * 0.1);
      }
      moved.subVectors(knee.at, hip.at);
      const back = -moved.dot(pelvis) - 0.3 * moved.length();
      if (back > 0) {
        knee.at.addScaledVector(pelvis, back * 0.4);
        hip.at.addScaledVector(pelvis, -back * 0.2);
      }
    }
  }

  /** Forward direction of a body part, from its left, its right and a point above. */
  private sideOf(left: PartName, right: PartName, above: PartName, out: THREE.Vector3): THREE.Vector3 | null {
    const [l, r, up] = [this.named.get(left), this.named.get(right), this.named.get(above)];
    if (!l || !r || !up) return null;
    across.subVectors(l.at, r.at);
    upwards.copy(up.at).addScaledVector(l.at, -0.5).addScaledVector(r.at, -0.5);
    return out.crossVectors(across, upwards).normalize();
  }

  private fill(): void {
    for (const { ball, a, b } of this.between) ball.at.addVectors(a.at, b.at).multiplyScalar(0.5);
  }

  /** Bones, joints and muscles. */
  private join(): void {
    const { named, links, fall } = this;
    const slow = fall.yields ?? 0.5;
    const add = (a: PartName, b: PartName, least = 1, most = 1, holds = Infinity, yields = 0) => {
      const [from, to] = [named.get(a), named.get(b)];
      if (!from || !to) return;
      const long = from.at.distanceTo(to.at);
      links.push({ a: from, b: to, least: long * least, most: long * most, holds, yields });
    };
    /** Limits in metres, for parts that keep clear of each other or do not stretch further. `whole` measures along the joints between. */
    const limit = (a: PartName, b: PartName, least: number, most: number, whole: PartName[] = [a, b]) => {
      const list = whole.map((n) => named.get(n));
      if (list.some((p) => !p)) return;
      const long = list.slice(1).reduce((sum, p, i) => sum + p!.at.distanceTo(list[i]!.at), 0);
      links.push({ a: named.get(a)!, b: named.get(b)!, least: least * long, most: most * long, holds: Infinity, yields: 0 });
    };
    // Hips and chest are solid.
    for (const [a, b] of [['hip_l', 'hip_r'], ['hips', 'hip_l'], ['hips', 'hip_r'], ['hips', 'belly'], ['shoulder_l', 'shoulder_r'], ['chest', 'shoulder_l'], ['chest', 'shoulder_r'], ['neck', 'shoulder_l'], ['neck', 'shoulder_r'], ['chest', 'neck'], ['belly', 'chest'], ['neck', 'skull'], ['skull', 'face'], ['hips', 'tail'], ['tail', 'tip']] as const) add(a, b);
    limit('hips', 'chest', 0.84, 1, ['hips', 'belly', 'chest']);
    limit('hips', 'neck', 0.74, 1, ['hips', 'belly', 'chest', 'neck']);
    limit('hips', 'tip', 0.75, 1, ['hips', 'tail', 'tip']);
    limit('belly', 'tail', 0.8, 1, ['belly', 'hips', 'tail']);
    add('belly', 'hip_l', 0.88, 1.1);
    add('belly', 'hip_r', 0.88, 1.1);
    for (const s of ['l', 'r'] as const) {
      const other = s === 'l' ? 'r' : 'l';
      add('belly', `shoulder_${s}`, 0.86, 1.12);
      add(`hip_${s}`, `shoulder_${s}`, 0.62, 1.12);
      add(`hip_${s}`, `shoulder_${other}`, 0.7, 1.1);
      add('skull', `shoulder_${s}`, 0.72, 1.32);
      add('face', `shoulder_${s}`, 0.62, 1.4);
      add(`shoulder_${s}`, `elbow_${s}`);
      add(`elbow_${s}`, `wrist_${s}`);
      limit(`shoulder_${s}`, `wrist_${s}`, 0.36, 0.99, [`shoulder_${s}`, `elbow_${s}`, `wrist_${s}`]);
      add(`hip_${s}`, `knee_${s}`);
      add(`knee_${s}`, `ankle_${s}`);
      add(`ankle_${s}`, `toes_${s}`);
      add(`knee_${s}`, `toes_${s}`, 0.92, 1.12);
      limit(`hip_${s}`, `ankle_${s}`, 0.4, 0.985, [`hip_${s}`, `knee_${s}`, `ankle_${s}`]);
      limit('chest', `knee_${s}`, 0.34, 1.02, ['chest', 'belly', 'hips', `hip_${s}`, `knee_${s}`]);
      // Arms stay outside the body.
      for (const part of ['hips', 'belly', 'chest'] as const) for (const limb of [`wrist_${s}`, `elbow_${s}`] as const) this.keepOut(part, limb, 0.16);
      this.keepOut('skull', `wrist_${s}`, 0.15);
      const leg = fall.legs[s === 'l' ? 0 : 1];
      add(`hip_${s}`, `ankle_${s}`, 1, 1, leg, slow);
      add('chest', `knee_${s}`, 1, 1, Math.min(leg, fall.back), slow);
      add('chest', `wrist_${s}`, 1, 1, fall.arms, slow * 0.6);
      add(`shoulder_${s}`, `wrist_${s}`, 1, 1, fall.arms, slow * 0.6);
      add(`hip_${s}`, `shoulder_${s}`, 1, 1, fall.back, slow);
      add('face', `shoulder_${s}`, 1, 1, fall.neck, slow * 0.5);
    }
    add('neck', 'face', 0.84, 1.12);
    add('chest', 'face', 0.62, 1.16);
    add('chest', 'face', 1, 1, fall.neck, slow * 0.5);
    add('hips', 'neck', 1, 1, fall.back, slow);
    this.keepOut('knee_l', 'knee_r', 0.13);
    this.keepOut('ankle_l', 'ankle_r', 0.11);
    limit('knee_l', 'knee_r', 0, 0.86, ['knee_l', 'hip_l', 'hip_r', 'knee_r']);
  }

  /** Never closer than this, in metres, unless they were already. */
  private keepOut(a: PartName, b: PartName, least: number): void {
    const [from, to] = [this.named.get(a), this.named.get(b)];
    if (from && to) this.links.push({ a: from, b: to, least: Math.min(least, from.at.distanceTo(to.at)), most: Infinity, holds: Infinity, yields: 0 });
  }

  /** Hands the pose to the skeleton. `toWorld` is where the zombie's own space lies now. */
  pose(toWorld: THREE.Matrix4): void {
    this.undo.copy(toWorld).invert();
    this.turnBones();
    const { rig, twist, limb } = this;
    // Head and back let go of how they were held while it stood. Limbs keep the way they are turned.
    const held = Math.max(0, 1 - this.time / 0.5);
    rig.turn.forEach((turn, i) => {
      if (limb && !limb.driven.has(i)) return;
      if (this.trunk.has(i)) turn.multiply(own.identity().slerp(twist[i]!, held));
      else turn.multiply(twist[i]!);
    });
    if (limb) rig.turn.forEach((turn, i) => !limb.driven.has(i) && turn.copy(rig.turn[limb.follows]!));
    const { anchor } = this;
    if (anchor.name === 'hips') a.copy(rig.rest[anchor.bone]!);
    else {
      // The hips are gone, so the whole is moved until this part is where it belongs.
      rig.shift.set(0, 0, 0);
      rig.place();
      rig.point(anchor.bone, anchor.rest, a);
    }
    rig.shift.copy(offset.copy(anchor.at).applyMatrix4(this.undo)).sub(a);
  }

  private readonly trunk = new Set<number>();

  /** Works out the turn of every bone from where the joints are. */
  private turnBones(): void {
    const { rig, named, undo, trunk, has, limb } = this;
    const here = (name: PartName, out: THREE.Vector3) => out.copy(named.get(name)!.at).applyMatrix4(undo);
    /** Turn of a solid part, from two points on its sides and the direction between two others. */
    const solid = (left: PartName, right: PartName, from: PartName, to: PartName, out: THREE.Quaternion) => {
      const rest = (name: PartName) => named.get(name)!.rest;
      restSide.subVectors(rest(left), rest(right));
      restAlong.subVectors(rest(to), rest(from));
      nowSide.subVectors(here(left, a), here(right, b));
      nowAlong.subVectors(here(to, a), here(from, b));
      return aim(restAlong, restSide, nowAlong, nowSide, out);
    };
    const set = (usual: string, turn: THREE.Quaternion) => {
      const name = limb ? limb.bone(usual) : usual;
      if (name === null || !rig.has(name)) return;
      const bone = rig.find(name);
      rig.turn[bone]!.copy(turn);
      limb?.driven.add(bone);
      if (!/_[lr]$/.test(usual)) trunk.add(bone);
    };
    if (has.head) {
      // The head turns with the face.
      restAlong.subVectors(named.get('skull')!.rest, named.get('neck')!.rest);
      restSide.subVectors(named.get('face')!.rest, named.get('skull')!.rest);
      nowAlong.subVectors(here('skull', a), here('neck', b));
      nowSide.subVectors(here('face', a), here('skull', b));
      aim(restAlong, restSide, nowAlong, nowSide, head);
    }
    if (has.low) solid('hip_l', 'hip_r', 'hips', 'belly', lower);
    if (has.high) solid('shoulder_l', 'shoulder_r', 'chest', 'neck', upper);
    // What is missing turns with what is there. An arm on its own only has itself.
    if (!has.high) upper.copy(has.low ? lower : has.head ? head : this.first[limb!.follows]!);
    if (!has.low) lower.copy(upper);
    if (!has.head) head.copy(upper);
    set('hips', lower);
    for (const [name, share] of [['spine_1', 0.16], ['spine_2', 0.38], ['spine_3', 0.62], ['spine_4', 0.84], ['spine_5', 1]] as const) set(name, mixed.slerpQuaternions(lower, upper, share));
    set('neck_1', mixed.slerpQuaternions(upper, head, 0.35));
    set('neck_2', mixed.slerpQuaternions(upper, head, 0.7));
    set('head', head);
    /** Swings a bone so that it points from one joint to the next. */
    const swing = (bone: string, from: PartName, to: PartName, parent: THREE.Quaternion, out: THREE.Quaternion) => {
      out.copy(parent);
      restAlong.subVectors(named.get(to)!.rest, named.get(from)!.rest).applyQuaternion(out).normalize();
      nowAlong.subVectors(here(to, a), here(from, b)).normalize();
      out.premultiply(own.setFromUnitVectors(restAlong, nowAlong));
      set(bone, out);
    };
    for (const s of ['l', 'r'] as const) {
      set(`shoulder_${s}`, upper);
      if (named.has(`elbow_${s}`)) {
        swing(`arm_${s}`, `shoulder_${s}`, `elbow_${s}`, upper, along);
        swing(`forearm_${s}`, `elbow_${s}`, `wrist_${s}`, along, along);
        set(`hand_${s}`, along);
      } else for (const bone of ['arm', 'forearm', 'hand']) set(`${bone}_${s}`, upper);
      if (!named.has(`knee_${s}`)) {
        for (const bone of ['thigh', 'shin', 'foot', 'toes']) set(`${bone}_${s}`, lower);
        continue;
      }
      swing(`thigh_${s}`, `hip_${s}`, `knee_${s}`, lower, along);
      swing(`shin_${s}`, `knee_${s}`, `ankle_${s}`, along, along);
      swing(`foot_${s}`, `ankle_${s}`, `toes_${s}`, along, along);
      set(`toes_${s}`, along);
    }
    if (!named.has('tail')) return;
    swing('tail_1', 'hips', 'tail', lower, along);
    set('tail_2', along);
    swing('tail_3', 'tail', 'tip', along, along);
    set('tail_4', along);
  }
}

const NONE: readonly Ball[] = [];
const offset = new THREE.Vector3();
const apart = new THREE.Vector3();
const moved = new THREE.Vector3();
const gap = new THREE.Vector3();
const ahead = new THREE.Vector3();
const across = new THREE.Vector3();
const upwards = new THREE.Vector3();
const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
const restSide = new THREE.Vector3();
const restAlong = new THREE.Vector3();
const nowSide = new THREE.Vector3();
const nowAlong = new THREE.Vector3();
const own = new THREE.Quaternion();
const lower = new THREE.Quaternion();
const upper = new THREE.Quaternion();
const head = new THREE.Quaternion();
const mixed = new THREE.Quaternion();
const along = new THREE.Quaternion();
