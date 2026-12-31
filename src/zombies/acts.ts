import * as THREE from 'three';
import { ATTACKS, BLOW, DEATH, KNEELS, STUMBLE, SWIPE, ZOMBIES, nearest, type ZombieKind } from '../config/tuning';
import type { Doing, Hand } from '../core/simulation';
import { smooth } from '../player/motion';
import { aim, lean, noise, type Stride } from './motion';
import { Pose } from './moves';
import { CLIMB, DROPPING, FLUNG, GET_UP, KNEEL, MAUL, POUNCE } from './poses';
import type { HitPlace } from './hitSpots';
import type { Rig } from './rig';

/** What a zombie's body should be doing on top of walking. Every value glides to its goal, so nothing ever jumps. */
interface Wish {
  /** Hands stretched out to the player, 0 to 1. */
  reach: number;
  /** Arms thrown out to the sides, 0 to 1. */
  spread: number;
  /** Extra lean of the back and head forwards, in degrees. */
  bend: number;
  /** Chest and shoulders turned to the left, in degrees. */
  twist: number;
  nod: number;
  /** Sinking through the knees, in leg lengths. */
  crouch: number;
  /** Open mouth, in radians. */
  jaw: number;
  /** Trembling with effort, 0 to 1. */
  shiver: number;
}
const CALM: Wish = { reach: 0, spread: 0, bend: 0, twist: 0, nod: 0, crouch: 0, jaw: 0, shiver: 0 };
/** How quickly each value follows, per second. */
const HASTE: Wish = { reach: 7, spread: 9, bend: 10, twist: 19, nod: 11, crouch: 12, jaw: 14, shiver: 6 };

export interface Moment {
  readonly kind: ZombieKind;
  readonly doing: Doing;
  readonly distance: number;
  /** The spot the current attack is aimed at. */
  readonly aim: THREE.Vector3 | null;
  readonly eye: THREE.Vector3;
}

/** What it does in the last moment on its feet. */
const AGONY: Partial<Record<ZombieKind, Partial<Wish>>> = {
  bloater: { bend: -20, nod: -30, spread: 0.85, jaw: 0.95, shiver: 1.5 },
  screamer: { bend: -20, nod: -40, spread: 0.75, jaw: 1.05, shiver: 1.9 },
  hive: { bend: -16, jaw: 0.6, shiver: 1.6 },
};

const DEG = Math.PI / 180;
/** How far over the barricade each kind throws itself when it strikes, in metres. */
const OVER: Record<ZombieKind, number> = { walker: 1.0, runner: 1.08, spitter: 0.95, crawler: 0.55, armoured: 0.95, bloater: 0.75, screamer: 1.0, brute: 0.75, conductor: 0, hive: 0.5 };
/** Height of the platform edge a climbing zombie holds on to, and where it is. */
const EDGE_X = -4.82;

/** Works out what the body does, from what the rules say the zombie is busy with. */
export class Acts {
  readonly now: Wish = { ...CALM };
  /** Strength of the glowing part, 1 is normal. */
  glow = 1;
  /** Height above the floor while it flies. */
  lift = 0;
  /** How far it has thrown itself over the barricade, in metres. */
  forward = 0;
  footing = 1;
  floor = true;
  /** It has had its last word. */
  dying = false;
  /** `looks` keeps its eyes on you, whatever the pose. */
  readonly over = { pose: new Pose(), share: 0, looks: false };
  /** The hand that strikes: how far it is raised, how far it has come down across your face, and how much of all this there is. */
  readonly swipe = { hand: 'r' as Hand, raised: 0, down: 0, share: 0 };
  /** Where the last hits have knocked it: the head, the chest, each arm, and the knees. */
  private readonly knocked = { nod: new Recoil(15, 0.55), tip: new Recoil(13, 0.5), back: new Recoil(12, 0.55), side: new Recoil(11, 0.5), twist: new Recoil(10, 0.5), arm_l: new Recoil(10, 0.45), arm_r: new Recoil(10, 0.45), knees: new Recoil(9, 0.7) };
  private time: number;
  private readonly mirrored: boolean;
  private last: Doing['name'] = 'walking';
  private landed = 10;
  private readonly screams: number;

  constructor(private readonly random: () => number) {
    this.time = random() * 60;
    this.mirrored = random() < 0.5;
    this.screams = 5 + random() * 3;
  }

  /** Knocked by a hit. `side` is -1 to 1, from its right to its left; `strength` 1 is a normal shot. */
  hit(place: HitPlace, side: number, strength: number): void {
    const { knocked } = this;
    const about = () => (this.random() - 0.5) * 0.5;
    const s = strength;
    if (place === 'head') {
      // The head snaps back, the shoulders come after.
      knocked.nod.push(0.75 * s);
      knocked.tip.push((side * 0.55 + about()) * s);
      knocked.back.push(0.16 * s);
    } else if (place === 'arm') {
      // The hit shoulder is thrown back, and the arm with it.
      knocked.twist.push(side * 0.42 * s);
      knocked[side > 0 ? 'arm_l' : 'arm_r'].push(0.75 * s);
      knocked.nod.push(0.14 * s);
      knocked.side.push(side * 0.1 * s);
    } else if (place === 'leg') {
      // The knee gives way and it nearly falls.
      knocked.knees.push(0.13 * s);
      knocked.back.push(-0.3 * s);
      knocked.nod.push(-0.12 * s);
      knocked.side.push(side * 0.16 * s);
    } else {
      // It folds around the hit while the head keeps going.
      knocked.back.push(0.32 * s);
      knocked.nod.push(-0.3 * s);
      knocked.twist.push(side * 0.22 * s);
      knocked.side.push((side * 0.12 + about() * 0.2) * s);
    }
  }

  /** How far the chest is knocked back now. */
  get shove(): number {
    return this.knocked.back.value;
  }

  /** Sinking through the knees, in leg lengths. */
  get crouch(): number {
    return Math.max(0, this.now.crouch + this.knocked.knees.value);
  }

  update(at: Moment, dt: number): void {
    this.time += dt;
    this.landed += dt;
    const { doing, kind } = at;
    const wish: Wish = { ...CALM };
    // Leaning back takes a moment, so it never jumps.
    this.forward *= Math.exp(-dt * 9);
    if (this.forward < 0.01) this.forward = 0;
    this.lift = 0.5 * Math.min(OVER[kind], this.forward);
    this.footing = 1;
    this.floor = true;
    this.over.looks = false;
    this.swipe.share = 0;
    let share = 0;
    let glow = 1;
    if (ZOMBIES[kind].stopAt === 0) {
      // The arms come up as it gets close enough to grab.
      wish.reach = 0.92 * smooth(nearest(kind) + 1.9, nearest(kind) + 0.35, at.distance);
      wish.jaw = wish.reach * 0.3;
      wish.bend = wish.reach * 8;
    }
    if (kind === 'screamer') {
      const t = this.time % this.screams;
      const cry = smooth(0, 0.35, t) * smooth(1.7, 1.25, t);
      Object.assign(wish, { jaw: Math.max(wish.jaw, cry * 0.75), nod: -30 * cry, bend: wish.bend - 14 * cry, shiver: cry * 0.8, spread: 0.45 * cry });
    }
    switch (doing.name) {
      case 'striking': {
        // Throws itself over the barricade behind the hand that comes down.
        const { time, hand } = doing;
        this.strike(time, SWIPE.lands, hand, wish);
        const there = smooth(0.12, SWIPE.lands, time) * smooth(SWIPE.lasts, SWIPE.lasts - 0.42, time);
        Object.assign(wish, { reach: 1, bend: -8 + 44 * there, jaw: 0.72, nod: -10 - 16 * there, shiver: 0.2 });
        // From behind the others it has further to go.
        const behind = Math.min(SWIPE.over, Math.max(0, at.distance - nearest(kind)));
        this.forward = Math.max(this.forward, (OVER[kind] + behind) * there);
        this.lift = 0.5 * Math.min(OVER[kind], this.forward);
        this.floor = this.forward < 0.05;
        this.footing = this.floor ? 1 : 0;
        break;
      }
      case 'pouncing': {
        const t = Math.min(1, doing.time / DEATH.leap);
        POUNCE.sample(t, this.over.pose, this.mirrored);
        share = smooth(0, 0.1, doing.time);
        this.lift += 0.85 * 4 * t * (1 - t);
        this.footing = 0;
        this.floor = t > 0.9;
        Object.assign(wish, { reach: smooth(0.1, 0.5, t), bend: 0, nod: 0, jaw: 0.75 });
        this.over.looks = true;
        break;
      }
      case 'mauling':
        MAUL.sample(doing.time % MAUL.ends, this.over.pose, this.mirrored);
        share = 1;
        this.over.looks = true;
        this.footing = 0;
        Object.assign(wish, { reach: 0.8, bend: 0, nod: 0, jaw: 0.55 + 0.25 * Math.sin(this.time * 6), shiver: 0.5 });
        this.strike(doing.blow, DEATH.windUp, doing.hand, wish);
        wish.bend += 16 * this.swipe.down * this.swipe.share;
        break;
      case 'stumbling': {
        const s = Math.sin(Math.PI * Math.min(1, doing.time / STUMBLE.lasts));
        Object.assign(wish, { bend: 30 * s, crouch: 0.16 * s, spread: 0.75 * s, nod: -18 * s });
        break;
      }
      case 'kneeling':
        KNEEL.sample(doing.time, this.over.pose);
        share = smooth(0, 0.2, doing.time) * smooth(KNEELS, KNEELS - 0.4, doing.time);
        Object.assign(wish, { reach: 0, bend: 0, nod: 0, jaw: 0.5 + 0.2 * Math.sin(this.time * 5), shiver: 0.35 * share });
        break;
      case 'attacking':
        glow = this.attack(doing, wish);
        break;
      case 'smiting': {
        // Draws himself up to his full height, throws all of it into the blow, and stays bent over you.
        const { time } = doing;
        const up = smooth(0, 0.7, time);
        const down = smooth(BLOW.lands - 0.24, BLOW.lands + 0.04, time);
        const after = smooth(BLOW.lands + 0.6, BLOW.lands + 1.6, time);
        Object.assign(wish, { reach: 0, bend: -20 * up * (1 - down) + (44 - 18 * after) * down, nod: 6 * up * (1 - down) - 24 * down, twist: (16 * up * (1 - down) - 26 * down) * (1 - after), jaw: 0.75 * up, shiver: 0.5 * up * (1 - down) });
        glow = 1 + 5 * up * (1 - 0.5 * after);
        break;
      }
      case 'reeling': {
        const s = smooth(1.1, 0.2, doing.time);
        Object.assign(wish, { reach: 0, bend: -20 * s + 14 * smooth(0.9, 1.4, doing.time) * smooth(2.2, 1.7, doing.time), spread: 0.8 * s, nod: 16 * s, jaw: 0.35 });
        break;
      }
      case 'thrown': {
        const t = Math.min(1, doing.time / doing.flight);
        const heavy = doing.lasts - doing.flight < 1;
        const up = heavy ? 0 : 0.75 + 0.035 * Math.abs(doing.to.distance - doing.from.distance);
        this.lift += up * 4 * t * (1 - t);
        this.footing = t < 1 ? 0 : 1;
        Object.assign(wish, { reach: 0, bend: 0, jaw: 0.5 * (1 - t), spread: heavy ? 0.7 : 0 });
        if (heavy) {
          wish.bend = -24 * (1 - smooth(0.8, 1.6, doing.time / doing.flight));
          break;
        }
        if (t < 1) {
          FLUNG.sample(t, this.over.pose, this.mirrored);
          share = smooth(0, 0.14, doing.time);
        } else {
          share = this.getUp((doing.time - doing.flight) / (doing.lasts - doing.flight), 0.12);
        }
        break;
      }
      case 'entering':
        share = this.enter(doing, wish);
        break;
    }
    if (this.dying) Object.assign(wish, { reach: 0, crouch: 0, twist: 0 }, AGONY[kind]);
    if (this.last === 'thrown' && doing.name !== 'thrown') share = 0;
    this.last = doing.name;
    // Landing on its feet: down through the knees and up again.
    const absorbed = this.landed < 1.2 ? smooth(0, 0.07, this.landed) * smooth(1.1, 0.15, this.landed) : 0;
    wish.crouch = Math.max(wish.crouch, 0.4 * absorbed);
    wish.bend += 34 * absorbed;
    this.over.share = share;
    this.glow += (glow - this.glow) * Math.min(1, dt * 7);
    for (const key of Object.keys(HASTE) as (keyof Wish)[]) this.now[key] += (wish[key] - this.now[key]) * (1 - Math.exp(-dt * HASTE[key]));
    if (absorbed > 0.5) this.now.crouch = Math.max(this.now.crouch, wish.crouch * 0.9);
    for (const knock of Object.values(this.knocked)) knock.update(dt);
  }

  /** One blow with the open hand. `lands` is when it comes down. The shoulders turn with it. */
  private strike(time: number, lands: number, hand: Hand, wish: Wish): void {
    const { swipe } = this;
    const quick = lands * 0.32;
    swipe.hand = hand;
    swipe.raised = smooth(0, lands - quick, time);
    swipe.down = smooth(lands - quick, lands + quick * 0.55, time);
    swipe.share = smooth(lands + 0.5, lands + 0.22, time);
    wish.twist = (hand === 'l' ? 1 : -1) * (34 * swipe.raised - 72 * swipe.down) * swipe.share;
  }

  /** Lying still, then up on its feet. Returns how much the hand-made pose counts. */
  private getUp(t: number, still: number): number {
    const moving = Math.max(0, (t - still * 0.5) / (1 - still * 0.5));
    GET_UP.sample(moving * GET_UP.ends, this.over.pose, this.mirrored);
    return smooth(1.0, 0.82, t);
  }

  private attack(doing: Extract<Doing, { name: 'attacking' }>, wish: Wish): number {
    const { warning, travel } = ATTACKS[doing.kind];
    const t = doing.time;
    const charge = smooth(0, warning * 0.55, t);
    const away = smooth(warning + travel + 0.6, warning + travel + 0.1, t);
    if (doing.kind === 'spit') {
      const spat = smooth(warning - 0.12, warning + 0.04, t);
      // Leans back while the throat fills, then whips forward.
      Object.assign(wish, { bend: (-26 * charge * (1 - spat) + 24 * spat) * away, nod: (-24 * charge * (1 - spat) - 14 * spat) * away, jaw: (0.35 * charge + 0.45 * spat) * away, spread: 0.38 * charge * away, shiver: 0.7 * charge * (1 - spat), crouch: 0.05 * charge * away });
      return t < warning ? 1 + 7 * charge * (0.85 + 0.15 * Math.sin(t * 40)) : 1;
    }
    if (doing.kind === 'lunge') {
      const leap = Math.max(0, t - warning) / travel;
      Object.assign(wish, { crouch: 0.34 * charge * smooth(warning + 0.08, warning - 0.08, t), bend: leap > 0 ? 38 : 26 * charge, nod: leap > 0 ? -26 : -34 * charge, jaw: 0.72 * charge, spread: 0.95 * charge * smooth(warning + 0.1, warning - 0.1, t), shiver: 0.9 * charge * (leap > 0 ? 0 : 1), reach: leap > 0 ? 1 : 0 });
      if (leap > 0 && leap < 1) {
        this.lift = 0.62 * 4 * leap * (1 - leap);
        this.footing = 0;
      }
      return 1;
    }
    // The arm with the lamp is moved by the puppet. The rest of him leans into it.
    const thrown = smooth(warning - 0.1, warning + 0.15, t);
    Object.assign(wish, { bend: (-10 * charge * (1 - thrown) + 24 * thrown) * away, nod: -8 * charge * away, jaw: 0.4 * charge * away });
    return t < warning + travel ? 1 + 3.5 * charge : 1;
  }

  private enter({ way, time }: Extract<Doing, { name: 'entering' }>, wish: Wish): number {
    if (way === 'train') {
      if (time < 1.75) return this.getUp(time / 1.75, 0.1);
      if (time < 3.12) {
        // Down onto the stones.
        if (time < 2.35) return 0;
        DROPPING.sample((time - 2.4) / 0.46, this.over.pose, this.mirrored);
        if (time < 2.86) this.landed = 0;
        return 0.75 * smooth(2.35, 2.6, time) * smooth(3.12, 2.86, time);
      }
      // Through the water, arms out, and up the last step on one knee.
      wish.spread = 0.3 * smooth(3.12, 3.45, time) * smooth(4.7, 4.4, time);
      if (time < 4.7 || time > 6.1) return 0;
      const step = time - 4.7;
      this.floor = step > 0.75;
      this.footing = step > 0.75 ? 1 : 0;
      CLIMB.sample(0.75 + step * 0.95, this.over.pose, this.mirrored);
      return 0.9 * smooth(0, 0.28, step) * smooth(1.35, 0.95, step);
    }
    if (way === 'stairs') {
      if (time < 1.1 || time > 2.2) return 0;
      DROPPING.sample((time - 1.2) / 0.55, this.over.pose, this.mirrored);
      if (time < 1.75) {
        this.footing = 0;
        this.floor = false;
        this.landed = 0;
      }
      return smooth(1.1, 1.35, time) * smooth(2.2, 1.75, time);
    }
    if (time < 1.7) {
      Object.assign(wish, { reach: 0, spread: 0.35, nod: -12, jaw: 0.4 });
      return 0;
    }
    const t = time - 2.1;
    if (t < 0 || t > 2.5) return 0;
    this.floor = t > 1.75;
    this.footing = t > 1.75 ? 1 : 0;
    CLIMB.sample(t, this.over.pose, this.mirrored);
    return smooth(0, 0.35, t) * smooth(2.5, 2.0, t);
  }

  /** Bends the back, neck and jaw. `spine` and `neck` run from low to high. */
  bendBody(rig: Rig, spine: readonly number[], neck: readonly number[]): void {
    const { now, knocked, time } = this;
    const shiver = now.shiver * (Math.sin(time * 71) + Math.sin(time * 53 + 1)) * 0.5;
    const forward = now.bend * DEG;
    const twisted = now.twist * DEG;
    const { nod, tip, back, side, twist } = knocked;
    const each = 1 / Math.max(1, spine.length);
    spine.forEach((bone) => rig.twist(bone, lean(turn, (forward - back.value) * each, side.value * each + shiver * 0.012, (twist.value + twisted) * each)));
    neck.forEach((bone) => rig.twist(bone, lean(turn, (now.nod * DEG - nod.value) / neck.length, tip.value / neck.length + shiver * 0.02, (tip.value * 0.8 - twisted * 0.8) / neck.length + shiver * 0.015)));
    for (const s of ['l', 'r'] as const) {
      const { value } = knocked[`arm_${s}`];
      if (Math.abs(value) > 0.002 && rig.has(`arm_${s}`)) rig.twist(rig.find(`arm_${s}`), lean(turn, value * 0.8, (s === 'l' ? 1 : -1) * Math.abs(value) * 0.7));
    }
  }

  /** How far the mouth hangs open. It never stops moving. */
  get jaw(): number {
    const { time, now, knocked } = this;
    return 0.13 + 0.06 * Math.sin(time * 2.3) + 0.04 * Math.sin(time * 5.9 + 2) + now.jaw + Math.max(0, knocked.nod.value) * 0.6 + now.shiver * 0.05 * Math.sin(time * 61);
  }

  /** Stretches the arms to you, or out to the sides, or keeps the hands on the platform edge while climbing. */
  moveHands(rig: Rig, at: Moment, { toWorld }: Pick<Stride, 'toWorld'>, only: readonly ('l' | 'r')[] = ['l', 'r']): void {
    const { now, time, swipe } = this;
    toBody.copy(toWorld).invert();
    const climb = at.doing.name === 'entering' && at.doing.way === 'water' ? smooth(2.1, 2.5, at.doing.time) * smooth(3.75, 3.4, at.doing.time) : 0;
    for (const s of only) {
      const side = s === 'l' ? 1 : -1;
      const [arm, forearm, hand] = [rig.find(`arm_${s}`), rig.find(`forearm_${s}`), rig.find(`hand_${s}`)];
      const start = rig.at[arm]!;
      const long = rig.lengthTo(forearm) + rig.lengthTo(hand);
      goal.copy(rig.at[hand]!);
      if (now.spread > 0.01) {
        other.set(start.x + side * long * 0.8, start.y + long * (0.1 + 0.1 * Math.sin(time * 9 + side)), start.z + long * 0.42);
        goal.lerp(other, now.spread);
      }
      if (now.reach > 0.01) {
        // Each arm claws at its own rhythm.
        const claw = Math.sin(time * (5.1 + side * 0.7) + side);
        other.copy(at.aim ?? at.eye).applyMatrix4(toBody);
        other.x += side * (0.14 + 0.04 * claw);
        other.y += -0.3 + 0.1 * claw;
        other.sub(start);
        // Not quite stretched, so the elbows keep working.
        other.setLength(Math.min(other.length(), long * (0.9 + 0.07 * claw))).add(start);
        goal.lerp(other, now.reach);
      }
      if (climb > 0.01) {
        other.set(EDGE_X, 0.03, 0).applyMatrix4(toBody);
        other.x = side * 0.27;
        goal.lerp(other, climb);
      }
      const strikes = s === swipe.hand ? swipe.share : 0;
      if (strikes > 0.01) {
        // Up beside the head, then across your face from its own side to the other, fingers first.
        other.set(start.x + side * long * 0.34, start.y + long * 0.86, start.z - long * 0.12);
        goal.lerp(other, swipe.raised * strikes);
        other.copy(at.eye).applyMatrix4(toBody);
        const { down: d } = swipe;
        other.x += side * (0.36 - 0.8 * d);
        other.y += 0.3 - 0.66 * d;
        other.z -= 0.3 - 0.45 * d * (1 - d);
        other.sub(start);
        other.setLength(Math.min(other.length(), long * 0.985)).add(start);
        goal.lerp(other, smooth(0, 0.3, d) * strikes);
      }
      if (this.floor) goal.y = Math.max(goal.y, 0.045);
      const change = goal.distanceTo(rig.at[hand]!);
      if (change < 1e-3) continue;
      const share = Math.max(now.reach, now.spread * 0.6, climb, strikes);
      pole.copy(rig.at[forearm]!).sub(start).normalize().lerp(other.set(side * 0.55, -1, -0.25), share);
      rig.reach(arm, forearm, hand, goal, pole);
      // Palms down, fingers towards you.
      along.copy(rig.at[hand]!).sub(rig.at[forearm]!).normalize();
      // Raised, the hand is bent back. Coming down it hooks forwards.
      along.y += climb > 0 ? 0 : 0.35 * (1 - strikes) - 0.5 * swipe.down * strikes;
      restAlong.copy(rig.rest[hand]!).sub(rig.rest[forearm]!);
      rig.turn[hand]!.slerp(aim(restAlong, restPalm.set(-side, 0, 0), along, down.set(-side * 0.5 * strikes, -1 + 0.6 * strikes, 0.1 + 0.8 * strikes), turn), Math.max(now.reach, climb, strikes) * 0.8);
    }
  }
}

/** Thrown out of place in an instant, then pulled back like a spring. */
class Recoil {
  value = 0;
  private speed = 0;
  private readonly stiff: number;
  private readonly damp: number;

  /** `pace` is how quickly it swings, `calm` how soon it stops: 1 never swings past the middle. */
  constructor(private readonly pace: number, calm: number) {
    this.stiff = pace * pace;
    this.damp = 2 * calm * pace;
  }

  /** Throws it about `far` out of place. */
  push(far: number): void {
    // Hits in quick succession add up, but never fold a body in half.
    this.speed = THREE.MathUtils.clamp(this.speed + far * this.pace * 2, -Math.abs(far) * this.pace * 3.4, Math.abs(far) * this.pace * 3.4);
  }

  update(dt: number): void {
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.speed += (-this.stiff * this.value - this.damp * this.speed) * h;
      this.value += this.speed * h;
    }
  }
}

/** Small steady turns of a pair of eyes that look at you, now and then jumping away for a moment. */
export function lookAround(time: number, own: number): number {
  const beat = Math.floor(time * 0.7 + own * 7);
  return noise(beat + own * 31) > 0.82 ? (noise(beat * 1.7) - 0.5) * 0.7 : 0;
}

const turn = new THREE.Quaternion();
const toBody = new THREE.Matrix4();
const goal = new THREE.Vector3();
const other = new THREE.Vector3();
const pole = new THREE.Vector3();
const along = new THREE.Vector3();
const restAlong = new THREE.Vector3();
const restPalm = new THREE.Vector3();
const down = new THREE.Vector3();
