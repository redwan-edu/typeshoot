import { BREACH, DEATH, PLAYER } from '../config/tuning';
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
export type Moment = 'dropGun' | 'floor' | 'heartbeat' | 'gasp' | 'lastGasp' | 'torch' | 'vomit' | 'choke' | 'drowned' | keyof LightLevels;

/** Height of the eyes of someone lying on the walkway. */
const LYING = PLAYER.walkwayHeight + 0.24;
const { standBack } = PLAYER;

/** What the last strike does to your head. */
const JOLT: Record<Cause, Key> = {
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
    const crushed = cause === 'breach';
    this.path = [JOLT[cause], ...(crushed ? CRUSHED : FALL)];
    this.moments = crushed ? DROWNING : MOMENTS;
    this.floor = crushed ? BREACH.floor : DEATH.floor;
  }

  /** How fast everything around you moves. It slows down for a moment when you are hit. */
  get pace(): number {
    return DEATH.slowest + (1 - DEATH.slowest) * smooth((this.time - DEATH.slowUntil) / 0.3);
  }

  /** The dark closing in from the edges, 0 to 1. Everything is black at 1. */
  get dark(): number {
    const { time } = this;
    // It breathes with your heart, which slows down.
    const beat = 0.035 * Math.max(0, Math.sin(time * (7 - time * 0.7)));
    return time >= DEATH.black ? 1 : Math.min(1, 0.15 * smooth(time / 0.4) + 0.14 * smooth((time - this.floor) / 1.6) + 0.71 * smooth((time - 3.6) / (DEATH.black - 3.6)) + beat * smooth(time - 1));
  }

  /** Lying on the floor, 0 or 1 with a short change between them. */
  get down(): number {
    return smooth((this.time - this.floor) / 0.1);
  }

  /** Your hands in front of your face, 0 to 1. */
  get defend(): number {
    return smooth(this.time / 0.2) * (1 - smooth((this.time - 2.9) / 0.6));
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
    const across = smooth(time / this.floor);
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
      const held = 0.7 * smooth(time / 0.4) * (1 - smooth((time - 3.6) / 1.2));
      const ahead = Math.max(0.3, eyes.z - this.face.z);
      const limit = (angle: number, low: number, high: number) => Math.min(high, Math.max(low, angle));
      eyes.pitch += (limit(Math.atan2(this.face.y - eyes.y, ahead), -0.3, 0.75) - eyes.pitch) * held;
      eyes.yaw += (limit(Math.atan2(eyes.x - this.face.x, ahead), -0.5, 0.5) - eyes.yaw) * held;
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
