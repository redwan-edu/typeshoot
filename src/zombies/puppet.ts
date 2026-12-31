import * as THREE from 'three';
import { ATTACKS, BLOW, WHIRL, type ZombieKind } from '../config/tuning';
import type { Doing, Glob } from '../core/simulation';
import { smooth } from '../player/motion';
import type { LightProbes } from '../world/lightProbes';
import type { LightLevels } from '../world/lightShow';
import { Acts, lookAround, type Moment } from './acts';
import { Biped } from './biped';
import { Crawler } from './crawler';
import { GAITS, type BipedName } from './gaits';
import type { HitPlace } from './hitSpots';
import { ERUPTS } from './deaths';
import { Hive } from './hive';
import { Lamp } from './lamp';
import { LoosePiece, type Lands } from './loosePiece';
import { Ragdoll, type Ball, type Fall, type PartName, type Passing } from './ragdoll';
import { lean, type Motion } from './motion';
import type { Moves } from './moves';
import type { Rig } from './rig';
import { freshLook } from './zombieMaterial';
import type { ZombieBody, ZombieModel } from './zombieModel';

/** Where the zombie's light comes from. */
export interface Surroundings {
  readonly probes: LightProbes;
  readonly show: { readonly levels: LightLevels; readonly blackout: number };
}

export interface PuppetInput {
  readonly x: number;
  readonly distance: number;
  /** Height of the floor it stands on. */
  readonly height?: number;
  /** Turned away from walking straight at the barricade, in radians. Positive is towards +x. */
  readonly facing: number;
  readonly doing?: Doing;
  readonly eye: THREE.Vector3;
  /** The spot its attack is aimed at. In front of the barricade if a shield is in the way. */
  readonly aim?: THREE.Vector3 | null;
  /** The poison it is about to throw. */
  readonly globs?: readonly Glob[];
  /** How high the bodies are piled at a place. */
  readonly pile?: (x: number, z: number) => number;
}

const WALKING: Doing = { name: 'walking' };

/** A zombie's body that moves by itself: tell it where to be and what it is busy with, and it works out how. */
export class Puppet {
  readonly group = new THREE.Group();
  readonly body: ZombieBody;
  /** Middle of each forehead, in the station's coordinates. */
  readonly foreheads: readonly THREE.Vector3[];
  /** Lean of each head to its left, in radians. */
  readonly tilts: number[];
  /** Heads that are dead while the rest lives on. Only The Hive has those. */
  private readonly limp = new Set<number>();
  readonly acts: Acts;
  readonly lamp: Lamp | null = null;
  readonly motion: Motion;
  private readonly rig: Rig;
  private readonly spine: readonly number[];
  private readonly neck: readonly number[];
  private readonly heads: readonly number[];
  private readonly jaws: readonly THREE.Quaternion[];
  private readonly eyes: readonly { turn: THREE.Quaternion; bone: number; head: number; own: number }[];
  private readonly last = { x: 0, distance: 0, fresh: true };
  private speed = 0;
  private time: number;
  private readonly size: number;
  /** Moves the body once it is dead. */
  ragdoll: Ragdoll | null = null;
  private height = 0;
  /** Height of the bodies under those that crawl. */
  private climbed = 0;
  private deadFor = 0;
  /** How it will fall, once it has stood for long enough. */
  private ending: { readonly fall: Fall; readonly stands: number; readonly random: () => number } | null = null;
  private input: PuppetInput | null = null;
  /** Parts that have come off. */
  private readonly gone = new Set<string>();

  constructor(private readonly model: ZombieModel, moves: Moves, random: () => number, outfit?: string, walk?: string) {
    this.body = model.take(outfit);
    const rig = (this.rig = this.body.rig);
    this.group.add(this.body.root);
    // Small differences in build, so no two look the same.
    const tall = (this.size = (0.95 + random() * 0.1) * (TALLER[model.name as ZombieKind] ?? 1));
    // The Hive turns round and round, so it has to be as wide as it is long.
    const wide = () => (model.name === 'hive' ? tall : tall * (0.97 + random() * 0.07));
    this.body.root.scale.set(wide(), tall, wide());
    freshLook(this.body.look, random() * 20);
    this.body.shade(true);
    for (const piece of this.body.pieces.values()) piece.visible = true;
    // Whoever had this body before may have died in it.
    for (const turned of rig.turn) turned.identity();
    rig.shift.set(0, 0, 0);
    if (model.name === 'bloater') this.swell(0);
    this.time = random() * 50;
    this.acts = new Acts(random);
    if (model.name === 'crawler') this.motion = new Crawler(rig, tall, random);
    else if (model.name === 'hive') this.motion = new Hive(rig, tall, random);
    else this.motion = new Biped(rig, GAITS[model.name as BipedName], moves, tall, random, walk);
    if (model.name === 'conductor') {
      this.lamp = new Lamp(rig, tall);
      this.group.userData.chain = this.lamp.chain;
    }
    const many = (names: readonly string[]) => names.filter((n) => rig.has(n)).map((n) => rig.find(n));
    this.spine = many(['spine_1', 'spine_2', 'spine_3', 'spine_4', 'spine_5']);
    this.neck = many(['neck_1', 'neck_2']);
    const ends = this.body.heads.map((_, i) => (i === 0 ? '' : `_${i + 1}`));
    this.heads = ends.map((end) => rig.find(`head${end}`));
    this.foreheads = ends.map(() => new THREE.Vector3());
    this.tilts = ends.map(() => 0);
    this.jaws = ends.map((end) => rig.follow(`jaw${end}`));
    this.eyes = ends.flatMap((end, i) => (['l', 'r'] as const).map((s) => ({ turn: rig.follow(`eye_${s}${end}`), bone: rig.find(`eye_${s}${end}`), head: rig.find(`head${end}`), own: i })));
  }

  update(input: PuppetInput, dt: number): void {
    const { acts, group, rig, last, motion } = this;
    const { x, distance, eye, doing = WALKING } = input;
    this.input = input;
    this.time += dt;
    const moment: Moment = { kind: this.model.name as ZombieKind, doing, distance, aim: input.aim ?? null, eye };
    acts.update(moment, dt);
    this.height = input.height ?? 0;
    group.position.set(x + acts.forward * Math.sin(input.facing), this.height + acts.lift, -distance + acts.forward * Math.cos(input.facing));
    if (input.pile && !(motion instanceof Biped)) group.position.y += this.climb(input.pile, dt);
    group.rotation.y = input.facing;
    group.updateMatrix();
    this.body.root.updateMatrix();
    toWorld.multiplyMatrices(group.matrix, this.body.root.matrix);
    if (last.fresh || Math.hypot(x - last.x, distance - last.distance) > 1) {
      motion.restart();
      this.lamp?.restart();
    } else if (dt > 0) {
      const forwards = ((x - last.x) * Math.sin(input.facing) + (last.distance - distance) * Math.cos(input.facing)) / dt;
      // In the air the legs don't walk.
      const sliding = doing.name === 'thrown' || doing.name === 'attacking' || doing.name === 'pouncing';
      this.speed += ((sliding ? 0 : forwards) - this.speed) * Math.min(1, dt * 9);
    }
    Object.assign(last, { x, distance, fresh: false });

    const flying = doing.name === 'thrown' && doing.time < doing.flight;
    if (motion instanceof Hive) motion.task = { doing, globs: input.globs ?? [] };
    motion.update({
      dt, speed: this.speed, toWorld, eye, footing: acts.footing, floor: acts.floor, crouch: acts.crouch, over: acts.over.share > 0 ? acts.over : null,
      pile: input.pile, rear: acts.now.reach, tumble: flying ? -Math.PI * 2 * smooth(0.05, 0.98, doing.time / doing.flight) : 0,
      act: () => this.bend(),
      hands: () => this.moveHands(moment, dt),
    });
    this.moveFaces(eye);
    rig.write();
    this.group.updateMatrixWorld(true);
    this.body.heads.forEach(({ word }, i) => {
      word.getWorldPosition(this.foreheads[i]!);
      up.set(0, 1, 0).applyQuaternion(rig.turn[this.heads[i]!]!);
      // Its heads look in all directions, and only the lean that you see counts.
      if (motion instanceof Hive) up.applyQuaternion(group.quaternion);
      // Words lean along a little, but stay easy to read.
      this.tilts[i]! += (0.26 * Math.tanh(Math.atan2(up.x, Math.max(0.3, up.y)) * 1.8) - this.tilts[i]!) * Math.min(1, dt * 10);
    });
    this.body.look.uGlow.value = acts.glow;
  }

  /** Metres per second it walks forwards. */
  get pace(): number {
    return this.speed;
  }

  /** It is dead. From now on `lie` moves it instead of `update`: it stays on its feet for `stands` seconds, and then falls. */
  die(fall: Fall, random: () => number, stands = 0): void {
    this.ending = { fall, stands, random };
    this.acts.dying = true;
    if (this.motion instanceof Hive) this.motion.die();
    if (stands === 0) this.letGo();
  }

  private letGo(): void {
    const { ending, motion, rig, group, model } = this;
    if (!ending) return;
    this.ending = null;
    if (motion instanceof Hive) {
      motion.drop();
      return;
    }
    toWorld.multiplyMatrices(group.matrix, this.body.root.matrix);
    const without = new Set<PartName>(this.gone.has('arm_l') ? ['elbow_l', 'wrist_l'] : []);
    this.ragdoll = new Ragdoll(rig, toWorld, ending.fall, this.speed, group.rotation.y, this.height, BULK[model.name as ZombieKind] ?? 1, ending.random, { without });
  }

  /** Stands where it is, for as long as nothing else happens to it. */
  stay(dt: number): void {
    if (this.input) this.update({ ...this.input, doing: WALKING, aim: null }, dt);
  }

  /** A part comes off and flies away, with `speed` in metres per second. `more` stays joined to it. Add its group to the scene. */
  tear([piece, ...more]: readonly [string, ...string[]], speed: THREE.Vector3, lands: Lands, random: () => number = Math.random): LoosePiece {
    for (const name of [piece, ...more]) this.gone.add(name);
    toWorld.multiplyMatrices(this.group.matrix, this.body.root.matrix);
    const size = piece === 'arm_l' ? BULK.brute! : 1;
    return new LoosePiece(this.body.tear(piece, ...more), piece, toWorld, speed, size, random, lands);
  }

  /** Where a joint is now, in the station. */
  joint(name: string, out: THREE.Vector3): THREE.Vector3 {
    const { rig } = this;
    return out.copy(rig.at[rig.find(name)]!).applyMatrix4(toWorld.multiplyMatrices(this.group.matrix, this.body.root.matrix));
  }

  /** Where one of The Hive's bodies holds its poison now, in the station. Null when it holds none. */
  lump(head: number, out: THREE.Vector3): THREE.Vector3 | null {
    const { motion } = this;
    if (!(motion instanceof Hive) || !motion.throwing(head, out)) return null;
    return out.applyMatrix4(toWorld.multiplyMatrices(this.group.matrix, this.body.root.matrix));
  }

  /** One of The Hive's mouths, in the station, and which way it looks. */
  mouth(head: number, out: THREE.Vector3, way: THREE.Vector3): void {
    const { motion } = this;
    if (!(motion instanceof Hive)) return;
    motion.mouthOf(head, out, way);
    out.applyMatrix4(toWorld.multiplyMatrices(this.group.matrix, this.body.root.matrix));
    way.transformDirection(toWorld);
  }

  /** Where a joint is on the resting body. */
  atRest(name: string): THREE.Vector3 {
    return this.rig.rest[this.rig.find(name)]!;
  }

  /** Falls and lies. `sunk` is how far it has gone into the floor, in metres. Returns false when nothing moves any more. */
  lie(dt: number, others: readonly Ball[], sunk: number, train: Passing | null = null): boolean {
    const { ragdoll, rig, group, body, motion } = this;
    this.deadFor += dt;
    if (this.ending && this.deadFor < this.ending.stands) {
      this.stay(dt);
      // The Hive swells up until it can't hold together any more.
      if (this.model.name === 'hive') body.root.scale.setScalar(this.size * (1 + 0.13 * (this.deadFor / ERUPTS) ** 2 * (1 + 0.15 * Math.sin(this.deadFor * 120))));
      if (this.model.name === 'bloater') this.swell(0.5 * (this.deadFor / this.ending.stands) ** 1.6 * (1 + 0.06 * Math.sin(this.deadFor * 90)));
      return true;
    }
    this.letGo();
    const glow = Math.max(0, 1 - this.deadFor / 1.3);
    // Whatever shone in it flickers and goes out.
    body.look.uGlow.value = glow * (Math.sin(this.deadFor * 47) + Math.sin(this.deadFor * 31) > -0.6 ? 1 : 0.15);
    if (ragdoll?.still && sunk === 0 && train === null) return false;
    if (ragdoll) {
      ragdoll.update(dt, others, train);
      const { at, height } = ragdoll.middle;
      group.position.set(at.x, at.y - height * this.size, at.z);
      group.updateMatrix();
      toWorld.multiplyMatrices(group.matrix, body.root.matrix);
      ragdoll.pose(toWorld);
      this.jaws.forEach((jaw) => lean(jaw, 0.42 * Math.min(1, this.deadFor * 4)));
      rig.place();
      this.lamp?.update(toWorld, dt, null, 0);
    } else {
      // What is left of The Hive, with all its bodies torn off, falls flat on the floor.
      const after = this.deadFor - ERUPTS;
      if (after > SETTLES && sunk === 0) return false;
      const flat = smooth(0.02, 0.3, after);
      body.root.scale.set(this.size * (1.1 + 0.1 * flat), this.size * (1.1 - 0.72 * flat), this.size * (1.1 + 0.1 * flat));
      body.root.updateMatrix();
      group.position.y = this.height;
      group.updateMatrix();
      toWorld.multiplyMatrices(group.matrix, body.root.matrix);
      motion.update({ dt, speed: 0, toWorld, eye: look.set(0, 0, 0), footing: 0 });
      rig.place();
    }
    group.position.y -= sunk;
    if (this.model.name === 'bloater') {
      // It has burst: what was round falls in.
      this.fallenIn = Math.min(1, this.fallenIn + dt / 0.14);
      this.swell(-0.42 * this.fallenIn);
    }
    rig.write();
    group.updateMatrixWorld(true);
    return true;
  }

  /** The belly grows by this share, or falls in. What hangs on it keeps its size. */
  private swell(amount: number): void {
    this.body.root.getObjectByName('spine_2')?.scale.setScalar(1 + amount);
    this.body.root.getObjectByName('spine_5')?.scale.setScalar(1 / (1 + amount));
  }
  private fallenIn = 0;

  /** Those that crawl go over a pile with their whole body at once. */
  private climb(pile: (x: number, z: number) => number, dt: number): number {
    const { x, z } = this.group.position;
    const wide = this.model.name === 'hive' ? 0.55 : 0.2;
    let high = 0;
    for (const [dx, dz] of [[0, 0], [-1, 0], [1, 0], [0, 1.4], [0, -1.4]] as const) high += pile(x + dx * wide, z + dz * wide) / 5;
    this.climbed += (Math.min(0.4, high * 1.5) - this.climbed) * (1 - Math.exp(-dt * 6));
    return this.climbed;
  }

  /** Knocked by a hit. `side` runs from -1, its right, to 1, its left. */
  hit(place: HitPlace, side: number, strength = 1): void {
    this.acts.hit(place, side, strength * (this.model.name === 'brute' || this.model.name === 'conductor' ? 0.5 : 1));
  }

  /** This head dies, or all of that body when it is torn off as a `whole`. What stays hangs down, and nothing in its face moves any more. */
  loseHead(head: number, whole = false): void {
    this.limp.add(head);
    if (this.motion instanceof Hive) this.motion.lose(head, whole);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.lamp?.chain.removeFromParent();
    this.lamp?.chain.dispose();
    this.model.giveBack(this.body);
  }

  private bend(): void {
    const { rig, acts } = this;
    acts.bendBody(rig, this.model.name === 'crawler' ? [] : this.spine, this.neck);
  }

  private moveHands(moment: Moment, dt: number): void {
    const { name } = this.model;
    if (name === 'crawler') {
      // Their hands are busy walking, except for the one that strikes.
      if (this.acts.swipe.share > 0.01) this.acts.moveHands(this.rig, moment, { toWorld }, [this.acts.swipe.hand]);
      return;
    }
    if (!this.lamp) {
      this.acts.moveHands(this.rig, moment, { toWorld });
      return;
    }
    this.acts.moveHands(this.rig, moment, { toWorld }, ['l']);
    this.swingLamp(moment, dt);
  }

  /** Raises the lamp, whirls it round once more, and lets it fly out over the barricade. */
  private swingLamp({ doing, aim, eye }: Moment, dt: number): void {
    const { rig } = this;
    const lamp = this.lamp!;
    const swinging = doing.name === 'attacking' && doing.kind === 'swing' && aim;
    const [arm, forearm, hand] = [rig.find('arm_r'), rig.find('forearm_r'), rig.find('hand_r')];
    if (doing.name === 'smiting') {
      this.smite(doing.time, eye, dt);
      return;
    }
    if (!swinging) {
      // It has struck the shield, and comes back at him.
      if (this.stopped > 0.5) lamp.bounce(pole.set(-1.2, 2.4, -6.5));
      this.stopped = 0;
      lamp.update(toWorld, dt, null, 0);
      return;
    }
    this.stopped += ((aim.z < 0 ? 1 : 0) - this.stopped) * (1 - Math.exp(-dt * 30));
    const { warning, travel } = ATTACKS.swing;
    const t = doing.time;
    const start = rig.at[arm]!;
    const long = rig.lengthTo(forearm) + rig.lengthTo(hand);
    const raised = smooth(0, 0.6, t) * smooth(warning + travel + 0.6, warning + travel, t);
    const thrown = smooth(warning - 0.05, warning + 0.18, t);
    const round = -t * (WHIRL.from + (t * WHIRL.faster) / 2);
    goal.set(start.x - long * 0.25 + Math.cos(round) * 0.12, start.y + long * 0.9, start.z + long * 0.2 + Math.sin(round) * 0.12);
    goal.lerp(other.set(start.x + long * 0.1, start.y + long * 0.15, start.z + long * 0.95), thrown);
    goal.lerpVectors(rig.at[hand]!, goal, raised);
    rig.reach(arm, forearm, hand, goal, pole.set(-0.8, -0.3, -0.5));
    rig.turn[hand]!.copy(rig.turn[forearm]!);

    const grip = other.copy(rig.at[hand]!).applyMatrix4(toWorld);
    if (t < warning) {
      // Round and round above his head.
      const wide = 0.75 * this.size * smooth(0.35, 0.9, t);
      goal.set(grip.x + Math.cos(round) * wide, grip.y + 0.12 + 0.1 * Math.sin(round * 2), grip.z + Math.sin(round) * wide);
      lamp.update(toWorld, dt, goal, smooth(0.25, 0.8, t));
      return;
    }
    // Out to one end of the marked half, across it, and back.
    const s = (t - warning) / travel;
    const side = Math.sign(aim.x) || 1;
    const { stopped } = this;
    const across = aim.x + side * 1.9 * (1 - 2 * smooth(0.45, 1.35, s)) * (1 - stopped);
    goal.set(across, THREE.MathUtils.lerp(1.75, aim.y, stopped), THREE.MathUtils.lerp(0.75, aim.z, stopped));
    // Against a shield it comes straight at you, and gets there with all its speed.
    const out = THREE.MathUtils.lerp(smooth(0, 0.55, s) * smooth(2.4, 1.35, s), Math.min(1, s * (0.4 + 0.6 * s)), stopped);
    goal.lerpVectors(grip.setY(grip.y + 0.1), goal, out);
    goal.y += Math.sin(Math.PI * Math.min(1, s * 1.6)) * 0.5 * (1 - s * 0.4);
    lamp.update(toWorld, dt, goal, smooth(3, 2, s));
  }

  /** Lifts the lamp high over his head, and brings it down on yours. */
  private smite(t: number, eye: THREE.Vector3, dt: number): void {
    const { rig } = this;
    const lamp = this.lamp!;
    const [arm, forearm, hand] = [rig.find('arm_r'), rig.find('forearm_r'), rig.find('hand_r')];
    const start = rig.at[arm]!;
    const long = rig.lengthTo(forearm) + rig.lengthTo(hand);
    const raised = smooth(0, 0.7, t) * smooth(BLOW.lands + 1.5, BLOW.lands + 0.7, t);
    const down = smooth(BLOW.lands - 0.3, BLOW.lands + 0.05, t);
    // Up over his shoulder, then forwards and down.
    goal.set(start.x + long * 0.1, start.y + long * 0.92, start.z - long * 0.18);
    goal.lerp(other.set(start.x + long * 0.3, start.y + long * 0.12, start.z + long * 0.94), down);
    goal.y += Math.sin(Math.PI * down) * long * 0.2;
    goal.lerpVectors(rig.at[hand]!, goal, raised);
    rig.reach(arm, forearm, hand, goal, pole.set(-0.8, -0.3, -0.5));
    rig.turn[hand]!.copy(rig.turn[forearm]!);

    if (t < BLOW.lands) this.head.copy(eye);
    const grip = other.copy(rig.at[hand]!).applyMatrix4(toWorld);
    // Swung up behind him first. From there it comes over in one great arc.
    const u = Math.min(1, Math.max(0, (t - BLOW.lands + 0.34) / 0.34)) ** 1.6;
    const [behind, over] = [pole.copy(grip).add(look.set(0.1, 0.62, -0.55)), look.copy(grip).lerp(this.head, 0.5)];
    over.y = Math.max(grip.y, this.head.y) + 1.5;
    goal.copy(behind).multiplyScalar((1 - u) ** 2).addScaledVector(over, 2 * u * (1 - u)).addScaledVector(this.head, u * u);
    // It goes on through where your head was, and down.
    const through = smooth(0, 0.22, t - BLOW.lands);
    goal.y -= 1.15 * through;
    goal.x += 0.35 * through;
    lamp.update(toWorld, dt, goal, smooth(0.1, 0.7, t) * smooth(BLOW.lands + 0.6, BLOW.lands + 0.25, t));
  }
  /** Where your head was when the lamp came down. */
  private readonly head = new THREE.Vector3();
  /** How far a shield is in the way of the lamp, 0 to 1. */
  private stopped = 0;

  /** Mouths hang open and move; eyes follow you even when the head does not. */
  private moveFaces(eye: THREE.Vector3): void {
    const { rig, acts, jaws, eyes, time, motion } = this;
    // The Hive's faces look in all directions, so left and right are different ones for each of them.
    const hive = motion instanceof Hive ? motion : null;
    const asItSees = (own: THREE.Quaternion, head: number) => hive && own.premultiply(hive.turnOf(head).to).multiply(hive.turnOf(head).back);
    jaws.forEach((jaw, i) => asItSees(lean(jaw, hive ? hive.mouths[i]! : acts.jaw, 0.05 * Math.sin(time * 1.3 + i)), i));
    look.copy(eye).applyMatrix4(toBody.copy(toWorld).invert());
    for (const { turn: own, bone, head, own: n } of eyes) {
      if (this.limp.has(n)) continue;
      other.copy(look).sub(rig.at[bone]!).applyQuaternion(turn.copy(rig.turn[head]!).invert()).normalize();
      if (hive) other.applyQuaternion(hive.turnOf(n).back);
      const away = lookAround(time, n);
      own.setFromEuler(angle.set(THREE.MathUtils.clamp(-Math.asin(THREE.MathUtils.clamp(other.y, -1, 1)), -0.35, 0.35), THREE.MathUtils.clamp(Math.atan2(other.x, other.z) + away, -0.5, 0.5), 0, 'YXZ'));
      asItSees(own, n);
    }
    // Both only follow the head, so they are worked out once more now that they changed.
    for (const { turn: own, bone, head } of eyes) rig.turn[bone]!.multiplyQuaternions(rig.turn[head]!, own);
    jaws.forEach((jaw, i) => rig.turn[rig.find(i === 0 ? 'jaw' : `jaw_${i + 1}`)]!.multiplyQuaternions(rig.turn[rig.find(i === 0 ? 'head' : `head_${i + 1}`)]!, jaw));
  }
}

/** How thick each kind is next to a Walker. */
const BULK: Partial<Record<ZombieKind, number>> = { armoured: 1.2, bloater: 1.55, brute: 1.7, conductor: 1.2 };

/** How much bigger than a grown man each kind is. The others were built in their own size. */
const TALLER: Partial<Record<ZombieKind, number>> = { hive: 1.2 };
/** Seconds until what is left of The Hive lies still for good. */
const SETTLES = 1.2;

const toWorld = new THREE.Matrix4();
const toBody = new THREE.Matrix4();
const up = new THREE.Vector3();
const goal = new THREE.Vector3();
const other = new THREE.Vector3();
const pole = new THREE.Vector3();
const look = new THREE.Vector3();
const turn = new THREE.Quaternion();
const angle = new THREE.Euler();
