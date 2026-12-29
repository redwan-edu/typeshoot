import * as THREE from 'three';
import type { Gore } from '../config/settings';
import { EXPRESS, PLATFORM, TRACK, type ZombieKind } from '../config/tuning';
import { smooth } from '../player/motion';
import { deathOf, type Beat, type Death } from './deaths';
import type { Ending } from './falls';
import { ENDS } from './hive';
import type { Surroundings } from './puppet';
import { SIDE, WATER, type Ball, type Passing } from './ragdoll';
import type { ZombieView } from './zombieView';

/** Seconds a body takes to sink into the floor, once there are too many. */
const SINKS = 3.2;
/** How far, in metres. */
const DEEP = 0.75;
/** Seconds a wound keeps spurting. */
const SPURTS = 1.1;
/** What a falling body sets off, for sounds and blood. Places are in the station's coordinates. */
export interface BodyEvents {
  /** Its chest hits the floor. `force` from 0 to 1. */
  landed(kind: ZombieKind, at: THREE.Vector3, force: number): void;
  /** Blood leaves a wound. `out` is its speed. */
  spurts(at: THREE.Vector3, out: THREE.Vector3, amount: number): void;
  /** It has come down here and bleeds out. */
  bleedsOut(kind: ZombieKind, at: THREE.Vector3): void;
  smoulders(at: THREE.Vector3): void;
  /** Acid boils here. */
  sizzles(at: THREE.Vector3): void;
  /** One of the things that make up its death. `at` is where it happens, and `force` from 0 to 1 how hard. */
  beat(beat: Beat, view: ZombieView, at: THREE.Vector3, force: number): void;
  /** It is dragged along the side of the train, and touches it here. */
  grinds(at: THREE.Vector3): void;
  /** Something that came off hits the floor: an arm, or a `stiff` helmet. */
  pieceLands(at: THREE.Vector3, force: number, stiff: boolean): void;
  /** It falls into the water between the rails. */
  splashes(at: THREE.Vector3): void;
  /** Ash drifts off its skin. */
  crumbles(at: THREE.Vector3): void;
}

/** The train always comes for The Conductor. If not, he sinks like everyone else after this many seconds. */
const LEFT_BEHIND = 25;
/** Beyond this nobody can see what hangs on the train. */
const LOST = -46;

/** The train on the free track, once a tall zombie has died. */
export interface Running {
  /** Where its front is along the track, in the station's coordinates. Null while it hasn't set out. */
  readonly nose: number | null;
  /** Seconds until it strikes this body, which is at `z` along the track now. Null if it doesn't come for it. */
  arrives(id: number, z: number): number | null;
}

/** One dead zombie. */
class Corpse {
  time = 0;
  /** Seconds since it began to sink. */
  sinking: number | null = null;
  readonly middle = new THREE.Vector3();
  private readonly death: Death;
  private nextBeat = 0;
  /** Set for those that turn to ash. They don't sink. */
  burns: boolean;
  private flakeIn = 0;
  private sizzleIn = 0;
  private down = false;
  private bled = false;
  private nextSpurt = 0;
  private pulse = 0;
  private struck = false;

  constructor(readonly view: ZombieView, about: Ending, private readonly gore: Gore, private readonly random: () => number) {
    const { puppet, model } = view;
    this.death = deathOf(model.name, about, random, gore);
    this.burns = this.death.beats.some(({ beat }) => beat === 'ash');
    if (model.name === 'spitter') view.open('throat', -0.1, 0.02, 0.21);
    if (model.name === 'screamer') view.open('head', 0.1, 0.02, 0.15);
    puppet.die(this.death.fall, random, this.death.stands);
    this.middle.copy(puppet.group.position);
  }

  /** What others can land on and climb over. */
  get balls(): readonly Ball[] {
    const { puppet, loose } = this.view;
    if (puppet.ragdoll) return loose.length === 0 ? puppet.ragdoll.balls : [...puppet.ragdoll.balls, ...loose.flatMap((piece) => piece.balls)];
    if (this.view.model.name !== 'hive' || this.time < this.death.stands) return NONE;
    this.heap ??= HEAP.map(([x, y, z, radius]) => ({ at: new THREE.Vector3(x, y, z).applyAxisAngle(UP, puppet.group.rotation.y).add(puppet.group.position), radius }));
    return [...this.heap, ...loose.flatMap((piece) => piece.balls)];
  }
  private heap: readonly Ball[] | null = null;

  /** Lies where the train will come. */
  private get onTrack(): boolean {
    return Math.abs(this.middle.x - TRACK.free) < EXPRESS.half + 0.5;
  }

  /** The train strikes The Conductor with its side, and takes everyone else who lies on the track along on its front. Returns what his body needs to know about it. */
  private meet({ nose, arrives }: Running): Passing | null {
    const { middle, view } = this;
    const { ragdoll } = view.puppet;
    if (!ragdoll) return null;
    if (view.model.name === 'conductor') {
      const eta = ragdoll.caught ? 0 : arrives(view.id, middle.z);
      return eta === null ? null : { nose, eta };
    }
    if (nose === null || !(ragdoll.carried || (this.onTrack && nose > middle.z - 1.5 && nose < middle.z + 4))) return null;
    return { nose, eta: 0 };
  }

  /** What the train and the shaking ground have done to it. */
  private report(dt: number, events: BodyEvents): void {
    const { view, middle } = this;
    const { ragdoll } = view.puppet;
    if (!ragdoll) return;
    for (const force of ragdoll.stagger?.shocks.splice(0) ?? []) events.beat('jolted', view, point.copy(middle).setY(0.1), force);
    if (!this.struck && (ragdoll.caught || ragdoll.carried)) {
      this.struck = true;
      events.beat('taken', view, point.copy(ragdoll.part('chest') ?? middle), 1);
    }
    if (!ragdoll.caught || middle.z < -30) return;
    this.grindIn -= dt;
    if (this.grindIn > 0) return;
    this.grindIn = 0.012;
    const part = ragdoll.part(TOUCHES[Math.floor(this.random() * TOUCHES.length)]!);
    if (part) events.grinds(point.copy(part).setX(SIDE + 0.02));
  }
  private grindIn = 0;

  /** Returns false once it is gone. */
  update(dt: number, others: readonly Ball[], light: Surroundings, eye: THREE.Vector3, events: BodyEvents, running: Running | null): boolean {
    const { view, middle } = this;
    const { name } = view.model;
    this.time += dt;
    const { beats } = this.death;
    while (this.nextBeat < beats.length && beats[this.nextBeat]!.at <= this.time) this.play(beats[this.nextBeat++]!, events);
    this.decay(name, dt, events);
    if (this.sinking !== null) this.sinking += dt;
    const t = Math.min(1, (this.sinking ?? 0) / SINKS);
    view.puppet.lie(dt, others, DEEP * t * t, running && this.meet(running));
    this.report(dt, events);
    view.moveLoose(dt, others, eye, DEEP * t * t);
    if (t >= 1 || view.ash >= 1 || middle.z < LOST) return false;
    const { ragdoll } = view.puppet;
    if (ragdoll) middle.set(ragdoll.middle.at.x, 0, ragdoll.middle.at.z);
    const chest = ragdoll?.part('chest') ?? ragdoll?.middle.at ?? middle;
    view.lie(dt, light, eye, middle, events.smoulders);
    if (view.ash > 0) this.scatter(dt, events);
    if (this.time < this.death.stands) return true;
    const low = ragdoll ? chest.y < 0.42 && !ragdoll.stagger && !ragdoll.caught : this.time > this.death.stands + 0.36;
    if (low && !this.down) {
      const wet = chest.x < PLATFORM.left && chest.y < WATER + 0.3;
      // On the way down to the rails it is not there yet.
      if (chest.x >= PLATFORM.left || wet || !this.death.fall.leaves) {
        this.down = true;
        this.bled = wet;
        if (wet) events.splashes(chest);
        else events.landed(name, chest, name === 'crawler' ? 0.15 : 1);
      }
    }
    if (this.down && !this.bled && this.time > 0.9) {
      this.bled = true;
      events.bleedsOut(name, chest);
    }
    if (ragdoll) this.spurt(dt, ragdoll.part('neck') ?? middle, ragdoll.part('skull') ?? middle, events);
    return true;
  }

  /** Something happens to its body. */
  private play({ beat }: Death['beats'][number], events: BodyEvents): void {
    const { view } = this;
    const { puppet } = view;
    point.copy(view.forehead);
    if (beat === 'throat') puppet.joint('throat', point);
    else if (beat === 'bursts') puppet.joint('spine_3', point);
    else if (beat === 'lamp') puppet.joint('lamp', point);
    else if (beat === 'caves' || beat === 'wave') point.copy(puppet.group.position);
    else if (beat === 'swells') point.copy(puppet.group.position).y += MASS;
    else if (beat === 'ash') view.crumble();
    else if (beat === 'erupts') {
      this.flyApart(events);
      point.copy(puppet.group.position).y += MASS;
    }
    events.beat(beat, view, point, 1);
  }

  /** Every body that is still a part of The Hive is blown out of the ring, some of them without their heads. */
  private flyApart(events: BodyEvents): void {
    const { view, random } = this;
    const { puppet } = view;
    const { position } = puppet.group;
    ENDS.forEach((end, i) => {
      const [body, head] = [`body_${i + 1}`, `head_${i + 1}`];
      for (const pieces of random() < 0.55 ? [[body, head]] : [[head], [body]]) {
        if (!pieces.some((piece) => view.has(piece))) continue;
        out.subVectors(puppet.joint(`chest${end}`, point), position).setY(0);
        if (out.lengthSq() < 1e-4) out.set(random() - 0.5, 0, 1);
        out.normalize().multiplyScalar(2.2 + 2.2 * random()).setY(2.9 + 2.1 * random() + (pieces[0] === head ? 1.1 : 0));
        // The barricade stops whatever comes your way.
        if (out.z > 0) out.z *= 0.45;
        view.lose(pieces, out, events.pieceLands);
      }
    });
  }

  /** What acid and light do to the body, moment by moment. */
  private decay(name: ZombieKind, dt: number, events: BodyEvents): void {
    const { uEaten, uCracks, uSoaked } = this.view.puppet.body.look;
    const { time, gore } = this;
    if (name === 'spitter' && gore === 'full') {
      uEaten.value = 0.8 * smooth(0.03, 2.6, time);
      this.sizzleIn -= dt;
      if (this.sizzleIn <= 0 && time < 3.4) {
        this.sizzleIn = 0.05 + 0.05 * time;
        this.view.puppet.joint('throat', point).x += (this.random() - 0.5) * 0.16;
        point.y += this.random() * 0.08;
        events.sizzles(point);
      }
    }
    // Everything that comes out of The Hive ends up on The Hive.
    if (name === 'hive' && gore === 'full') uSoaked.value = 0.3 * smooth(0, this.death.stands, time) + 0.5 * smooth(0, 0.12, time - this.death.stands);
    if (name !== 'screamer') return;
    const { stands } = this.death;
    const after = time - stands;
    uCracks.value = after < 0 ? (time / stands) ** 1.4 : Math.max(0.04, Math.exp(-after * (gore === 'full' ? 1.6 : 4)));
    if (after >= 0 && gore === 'full') uEaten.value = 0.78 * smooth(0, 0.09, after);
  }

  /** Flakes come off wherever it is falling apart. */
  private scatter(dt: number, events: BodyEvents): void {
    this.flakeIn -= dt;
    if (this.flakeIn > 0 || this.view.ash > 0.85) return;
    this.flakeIn = 0.022;
    for (const { point: at } of this.view.skin(2)) events.crumbles(at);
  }

  /** Blood keeps coming in beats, weaker every time. */
  private spurt(dt: number, neck: THREE.Vector3, head: THREE.Vector3, events: BodyEvents): void {
    const left = 1 - this.time / SPURTS;
    this.nextSpurt -= dt;
    if (left <= 0 || this.nextSpurt > 0) return;
    this.nextSpurt = 0.034;
    this.pulse += 0.034;
    const beat = Math.max(0, Math.sin(this.pulse * 26)) * left;
    if (beat < 0.1) return;
    out.subVectors(head, neck);
    if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
    out.normalize().multiplyScalar(0.8 + 1.5 * beat);
    out.x += (this.random() - 0.5) * 0.8;
    out.y += 0.9 * beat;
    out.z += (this.random() - 0.5) * 0.8;
    events.spurts(point.copy(head).lerp(neck, 0.35), out, Math.ceil(5 * beat));
  }
}

/** Everyone who has died in this run and still lies there. */
export class Bodies {
  private all: Corpse[] = [];

  /** A zombie dies and falls. */
  add(view: ZombieView, about: Ending, gore: Gore): void {
    this.all.push(new Corpse(view, about, gore, Math.random));
  }

  /** Everything that lies there turns to ash. */
  burn(): void {
    for (const corpse of this.all) {
      corpse.burns = true;
      corpse.view.crumble();
    }
  }

  /** Whatever something at this place could land on. */
  ballsNear({ x, z }: THREE.Vector3): readonly Ball[] {
    return this.all.filter((c) => c.sinking === null && Math.hypot(c.middle.x - x, c.middle.z - z) < 2.2).flatMap((c) => c.balls);
  }

  /** `keep` lists the bodies that stay. The others sink into the floor. */
  update(dt: number, running: Running | null, keep: ReadonlySet<number>, light: Surroundings, eye: THREE.Vector3, events: BodyEvents): void {
    for (const corpse of this.all) {
      if (corpse.sinking === null && !corpse.burns && !keep.has(corpse.view.id) && corpse.time > (corpse.view.model.name === 'conductor' ? LEFT_BEHIND : 1.6)) {
        corpse.sinking = 0;
        // Whoever lies on it comes down with it.
        for (const { view } of this.near(corpse)) view.puppet.ragdoll?.wake();
      }
      const others = corpse.view.puppet.ragdoll?.still ? NONE : this.near(corpse).flatMap((c) => c.balls);
      if (corpse.update(dt, others, light, eye, events, running)) continue;
      corpse.view.dispose();
      this.all = this.all.filter((c) => c !== corpse);
    }
  }

  /** How high they are piled at a place. */
  height(x: number, z: number): number {
    let high = 0;
    for (const { balls, middle, sinking } of this.all) {
      if (sinking !== null || Math.abs(x - middle.x) > 1.3 || Math.abs(z - middle.z) > 1.3) continue;
      for (const { at, radius } of balls) {
        // A foot is not a point.
        const wide = radius + 0.045;
        const far = (at.x - x) ** 2 + (at.z - z) ** 2;
        if (far < wide * wide) high = Math.max(high, at.y + Math.sqrt(wide * wide - far) - 0.05);
      }
    }
    return high;
  }

  get count(): number {
    return this.all.length;
  }

  /** The chest of the tall one for whom the train is here, for as long as you can see him. `struck` is only for somebody whom it has struck. */
  tallOne(struck: boolean): THREE.Vector3 | null {
    for (const { view: { puppet: { ragdoll } }, middle } of this.all) if (ragdoll && (ragdoll.caught || (!struck && ragdoll.stagger)) && middle.z > -32) return ragdoll.part('chest') ?? null;
    return null;
  }

  clear(): void {
    for (const { view } of this.all) view.dispose();
    this.all = [];
  }

  /** Those close enough to touch it. */
  private near(corpse: Corpse): Corpse[] {
    return this.all.filter((c) => c !== corpse && c.sinking === null && Math.hypot(c.middle.x - corpse.middle.x, c.middle.z - corpse.middle.z) < 2.6);
  }
}

/** What touches the side of the train. */
const TOUCHES = ['shoulder_l', 'shoulder_r', 'chest', 'hip_l', 'hip_r', 'knee_l', 'knee_r', 'elbow_r', 'ankle_l'] as const;
/** Height of the middle of The Hive, in metres. */
const MASS = 0.72;
/** What is left of The Hive lies flat: x, y, z and size of what others can climb on. */
const HEAP = [[0, 0.08, 0, 0.3], [0.42, 0.04, 0.2, 0.24], [-0.42, 0.04, 0.2, 0.24], [0.34, 0.04, -0.38, 0.24], [-0.34, 0.04, -0.38, 0.24], [0, 0.04, 0.5, 0.24]] as const;
const NONE: readonly Ball[] = [];
const UP = new THREE.Vector3(0, 1, 0);
const out = new THREE.Vector3();
const point = new THREE.Vector3();
