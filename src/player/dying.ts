import { BLOW, BREACH, DEATH, PLAYER } from '../config/tuning';
import type { Cause } from '../core/simulation';
import type { LightLevels } from '../world/lightShow';
import { Spring } from './motion';

export interface Eyes {
  x: number;
  y: number;
  z: number;
  pitch: number;
  /** Turned left. */
  yaw: number;
  /** Tilted left. */
  roll: number;
}
type Ease = 'in' | 'out' | 'both';
/** Where the eyes are at a moment. x is measured from where you stood. x, yaw and roll are positive towards the side you fall to. */
type Key = readonly [at: number, x: number, y: number, z: number, pitch: number, yaw: number, roll: number, ease: Ease];

/** Something that happens once on the way. */
export type Moment = 'dropGun' | 'blow' | 'floor' | 'heartbeat' | 'gasp' | 'lastGasp' | 'torch' | 'vomit' | 'choke' | 'drowned' | keyof LightLevels;

/** Height of the eyes of someone lying on the walkway. */
const LYING = PLAYER.walkwayHeight + 0.24;
const { standBack } = PLAYER;

/** What the last strike does to your head. */
const JOLT: Record<Exclude<Cause, 'blow'>, Key> = {
  /** Torn to the side by the hand. */
  claw: [0.11, 0.05, 1.95, standBack + 0.16, 0.06, 0.24, 0.2, 'out'],
  /** Your head snaps back. */
  spit: [0.12, 0, 2.02, standBack + 0.12, 0.3, 0.05, 0.08, 'out'],
  poison: [0.12, 0, 2.02, standBack + 0.12, 0.3, 0.05, 0.08, 'out'],
  /** Thrown back by what bursts through the barricade. */
  breach: [0.14, 0.06, 1.98, standBack + 0.2, 0.2, -0.05, 0.12, 'out'],
  lunge: [0.09, 0, 2.04, standBack + 0.3, 0.28, 0.05, 0.16, 'out'],
  /** Swept to the side by the lamp. */
  swing: [0.09, 0.28, 1.96, standBack + 0.05, -0.04, -0.4, -0.36, 'out'],
};
/** Thrown two feet back, one moment to see them come, and down on your back with the first one on top of you. */
const FALL: readonly Key[] = [
  [0.46, 0.04, 1.83, standBack + DEATH.back, 0.1, -0.04, 0.1, 'out'],
  [0.86, 0.02, 1.76, standBack + DEATH.back + 0.06, 0.1, 0.03, -0.07, 'both'],
  [DEATH.floor, 0.04, LYING, DEATH.lies, 0.72, 0.02, 0.2, 'in'],
];

const MOMENTS: readonly (readonly [number, Moment])[] = [
  [0.1, 'dropGun'], [0.5, 'gasp'], [0.75, 'heartbeat'], [DEATH.floor, 'floor'], [1.75, 'gasp'], [1.95, 'heartbeat'], [2.6, 'gasp'], [2.75, 'heartbeat'],
  [3.3, 'flicker'], [3.42, 'gasp'], [3.6, 'heartbeat'], [3.95, 'train'], [4.3, 'gasp'], [4.45, 'steady'], [4.55, 'heartbeat'], [4.95, 'torch'], [5.2, 'lastGasp'], [5.25, 'red'], [5.75, 'heartbeat'],
];

/** The Hive comes through the barricade: thrown back by the pieces, you look up at it, and it brings you down under it. */
const CRUSHED: readonly Key[] = [
  [0.32, 0.05, 1.8, standBack + 0.5, 0.26, 0.05, 0.08, 'out'],
  [BREACH.floor, 0.04, LYING, DEATH.lies, 0.66, 0.02, 0.16, 'in'],
];
/** All its mouths empty themselves over you, again and again, until you drown in it. */
const DROWNING: readonly (readonly [number, Moment])[] = [
  [0.1, 'dropGun'], [0.3, 'gasp'], [BREACH.floor, 'floor'], [1.2, 'heartbeat'], [1.35, 'gasp'], [BREACH.vomits, 'vomit'], [2.1, 'heartbeat'], [2.35, 'choke'],
  [BREACH.vomits + BREACH.heaves, 'vomit'], [2.95, 'heartbeat'], [3.25, 'choke'], [3.5, 'flicker'], [BREACH.vomits + 2 * BREACH.heaves, 'vomit'], [3.95, 'heartbeat'], [4.05, 'train'],
  [4.15, 'choke'], [4.5, 'steady'], [4.65, 'torch'], [4.75, 'drowned'], [4.9, 'heartbeat'], [5.2, 'red'], [5.8, 'heartbeat'],
];

/** The Conductor's lamp comes down on your head: you look up at it, reel, sink to your knees, and fall over. */
const FELLED: readonly Key[] = [
  [BLOW.lands - 0.35, 0, 2.0, standBack + 0.12, 0.26, 0.02, 0.02, 'both'],
  [BLOW.lands, 0, 1.97, standBack + 0.18, 0.34, 0, 0.03, 'both'],
  /** Driven down and to the side. */
  [BLOW.lands + 0.12, 0.09, 1.68, standBack + 0.34, -0.5, 0.12, 0.44, 'out'],
  [BLOW.lands + 0.55, -0.03, 1.76, standBack + DEATH.back, -0.16, -0.16, -0.16, 'both'],
  [BLOW.lands + 0.98, 0.07, 1.16, standBack + DEATH.back + 0.05, -0.12, 0.1, 0.16, 'in'],
  [BLOW.floor, 0.04, LYING, DEATH.lies, 0.72, 0.02, 0.2, 'in'],
];
/** You faint: your heart slows down, your eyes fall shut, and open once more. */
const FAINTING: readonly (readonly [number, Moment])[] = [
  [0.4, 'heartbeat'], [BLOW.lands, 'blow'], [BLOW.lands + 0.06, 'dropGun'], [BLOW.lands + 0.6, 'gasp'], [2.15, 'heartbeat'], [BLOW.floor, 'floor'], [3.0, 'heartbeat'], [3.2, 'gasp'],
  [3.5, 'flicker'], [3.75, 'heartbeat'], [3.95, 'train'], [4.2, 'gasp'], [4.45, 'steady'], [4.6, 'heartbeat'], [4.95, 'torch'], [5.2, 'lastGasp'], [5.25, 'red'], [5.75, 'heartbeat'],
];

/** The last moments, seen through the player's eyes. Knows nothing about graphics. */
export class Dying {
  readonly eyes: Eyes;
  time = 0;
  /** The face closest to yours. You can't look away. */
  face: { x: number; y: number; z: number } | null = null;
  private readonly path: readonly Key[];
  private readonly moments: readonly (readonly [number, Moment])[];
  /** When your back hits the walkway. */
  readonly floor: number;
  private next = 0;
  /** Blows that throw your head about while you lie there. */
  private readonly knocked = { pitch: new Spring(2.4, 0.3), yaw: new Spring(2.1, 0.34), roll: new Spring(1.9, 0.3) };

  /** `side` is the way you fall: -1 left, 1 right. `start` is what you see at the moment you are hit. `calm` moves the view less. */
  constructor(readonly cause: Cause, private readonly start: Eyes, private readonly side: -1 | 1, private readonly lieX: number, private readonly calm = 1) {
    this.eyes = { ...start };
    this.path = cause === 'blow' ? FELLED : [JOLT[cause], ...(cause === 'breach' ? CRUSHED : FALL)];
    this.moments = cause === 'blow' ? FAINTING : cause === 'breach' ? DROWNING : MOMENTS;
    this.floor = cause === 'blow' ? BLOW.floor : cause === 'breach' ? BREACH.floor : DEATH.floor;
  }

  /** Seconds since you were struck. Below zero while the lamp is still on its way. */
  get struck(): number {
    return this.time - (this.cause === 'blow' ? BLOW.lands : 0);
  }

  /** How fast everything around you moves. It slows down for a moment when you are hit. */
  get pace(): number {
    return this.struck < 0 ? 1 : DEATH.slowest + (1 - DEATH.slowest) * smooth((this.struck - DEATH.slowUntil) / 0.3);
  }

  /** The dark closing in from the edges, 0 to 1. Everything is black at 1. */
  get dark(): number {
    const { time } = this;
    // It breathes with your heart, which slows down.
    const beat = 0.035 * Math.max(0, Math.sin(time * (7 - time * 0.7)));
    if (this.cause === 'blow' && time < DEATH.black) {
      const { struck } = this;
      if (struck < 0) return 0.12 * smooth(time / 0.8);
      // Everything goes black for a moment. Then your eyes fall shut again and again.
      const shut = (at: number, long: number) => smooth(1 - Math.abs(time - at) / long);
      const faint = 0.2 + 0.12 * smooth(struck / 1.5) + 0.68 * smooth((time - 4.3) / (DEATH.black - 4.3));
      return Math.min(1, Math.max(0.92 * Math.exp(-struck * 3.4), faint, 0.8 * shut(2.62, 0.4), 0.94 * shut(3.85, 0.42)) + beat);
    }
    return time >= DEATH.black ? 1 : Math.min(1, 0.15 * smooth(time / 0.4) + 0.14 * smooth((time - this.floor) / 1.6) + 0.71 * smooth((time - 3.6) / (DEATH.black - 3.6)) + beat * smooth(time - 1));
  }

  /** How blurred everything is, 0 to 1: only a blow on the head does that. */
  get dazed(): number {
    const { struck, time } = this;
    if (this.cause !== 'blow' || struck < 0) return 0;
    return Math.min(1, Math.max(Math.exp(-struck * 1.3), 0.42 + 0.3 * Math.sin(time * 2.6)) * smooth(struck / 0.06));
  }

  /** Lying on the floor, 0 or 1 with a short change between them. */
  get down(): number {
    return smooth((this.time - this.floor) / 0.1);
  }

  /** Your hands in front of your face, 0 to 1. */
  get defend(): number {
    // Someone who has been knocked out lets them sink much sooner.
    return smooth(this.struck / 0.2) * (1 - smooth((this.struck - (this.cause === 'blow' ? 0.6 : 2.9)) / 0.6));
  }

  /** A hand lands on you. `from` is the side it comes from: -1 left, 1 right. */
  blow(from: number): void {
    const { pitch, yaw, roll } = this.knocked;
    pitch.push(-0.9 * this.calm);
    yaw.push(from * 2.6 * this.calm);
    roll.push(from * 2.2 * this.calm);
  }

  /** Moves on, and returns what happened in that time. */
  update(dt: number): Moment[] {
    this.time = Math.min(DEATH.lasts, this.time + dt);
    const happened: Moment[] = [];
    while (this.next < this.moments.length && this.moments[this.next]![0] <= this.time) happened.push(this.moments[this.next++]![1]);
    for (const part of Object.values(this.knocked)) part.update(0, dt);
    this.look();
    return happened;
  }

  /** Skips to the end without anything on the way. */
  finish(): void {
    this.time = DEATH.lasts;
    this.next = this.moments.length;
    this.look();
  }

  private look(): void {
    const { time, path, start, side, eyes, knocked } = this;
    let from: Key = [0, 0, start.y, start.z, start.pitch, -start.yaw * side, -start.roll * side, 'both'];
    let to = path[0]!;
    for (const key of path) {
      to = key;
      if (time <= key[0]) break;
      from = key;
    }
    const u = to === from ? 1 : (time - from[0]) / (to[0] - from[0]);
    const t = to[7] === 'in' ? u * u : to[7] === 'out' ? u * (2 - u) : smooth(u);
    const at = (i: 1 | 2 | 3 | 4 | 5 | 6) => from[i] + (to[i] - from[i]) * t;
    // Slides to the spot where you will lie, which is never against a wall.
    const across = smooth(this.struck / (this.floor - time + this.struck));
    eyes.x = start.x + (this.lieX - start.x) * across + at(1) * side;
    [eyes.y, eyes.z, eyes.pitch, eyes.yaw, eyes.roll] = [at(2), at(3), at(4), -at(5) * side, -at(6) * side];
    const since = time - this.floor;
    if (since > 0) {
      // The head bounces once. Then it comes up to look at them, and in the end it falls to the side.
      eyes.y += 0.06 * Math.abs(Math.sin(since * 15)) * Math.exp(-since * 9);
      const sinks = smooth((time - 3.7) / 1.5);
      eyes.pitch += (0.4 - eyes.pitch) * smooth(since / 0.5) - 0.1 * sinks;
      eyes.roll -= side * 0.42 * sinks;
      eyes.y -= 0.08 * sinks;
      // Struggling for air.
      eyes.pitch += 0.012 * Math.sin(since * 7.3) * (1 - sinks) * this.calm;
    }
    if (this.face) {
      // Until the lamp comes down you stare up at whoever holds it, and once more when you lie there.
      const until = this.cause === 'blow' ? Math.max(1 - smooth((this.struck + 0.05) / 0.05), smooth(since / 0.5)) : 1;
      const held = 0.7 * smooth(time / 0.4) * (1 - smooth((time - 3.6) / 1.2)) * until;
      const ahead = Math.max(0.3, eyes.z - this.face.z);
      const limit = (angle: number, low: number, high: number) => Math.min(high, Math.max(low, angle));
      eyes.pitch += (limit(Math.atan2(this.face.y - eyes.y, ahead), -0.3, 0.75) - eyes.pitch) * held;
      // He may stand further to the side than those who lie on top of you.
      const aside = this.cause === 'blow' ? 1.05 : 0.5;
      eyes.yaw += (limit(Math.atan2(eyes.x - this.face.x, ahead), -aside, aside) - eyes.yaw) * held;
    }
    eyes.pitch += knocked.pitch.value;
    eyes.yaw += knocked.yaw.value;
    eyes.roll += knocked.roll.value;
  }
}

const smooth = (t: number): number => {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
};
