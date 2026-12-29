import * as THREE from 'three';
import { Ribbons } from './ribbons';

interface SpecksOptions {
  readonly count: number;
  readonly glowing: boolean;
  /** Colour when new and when old. */
  readonly colours: readonly [THREE.Color, THREE.Color];
  /** Thickness in metres. */
  readonly width: number;
  /** Seconds of flight that one streak covers. */
  readonly trail: number;
  readonly life: number;
  /** Metres per second added downwards each second. */
  readonly gravity: number;
  /** Share of the speed lost per second to the air. */
  readonly drag: number;
  /** Share of the speed kept when it hits the floor. 0 sticks. */
  readonly bounce: number;
  /**
   * A liquid breaks up into drops of every size, and they don't all leave at once: this is how many seconds the last
   * ones wait. Left out for sparks, which are all alike.
   */
  readonly gush?: number;
}

/** Fast little things that fly, fall and bounce on the floor: sparks and drops of blood. */
export class Specks {
  readonly ribbons: Ribbons;
  private readonly at: Float32Array;
  private readonly speed: Float32Array;
  private readonly age: Float32Array;
  /** Seconds until it leaves, below 0 once it flies. */
  private readonly wait: Float32Array;
  /** How thick it is, and how long its streak, compared to the others. */
  private readonly size: Float32Array;
  private readonly tail: Float32Array;
  private next = 0;

  constructor(private readonly options: SpecksOptions, private readonly random: () => number = Math.random) {
    this.ribbons = new Ribbons(options.count, { glowing: options.glowing });
    this.at = new Float32Array(options.count * 3);
    this.speed = new Float32Array(options.count * 3);
    this.age = new Float32Array(options.count).fill(1);
    this.wait = new Float32Array(options.count);
    this.size = new Float32Array(options.count).fill(1);
    this.tail = new Float32Array(options.count).fill(1);
  }

  /** Sends out specks. `spread` is the size of the random part of the speed. */
  emit(from: THREE.Vector3, speed: THREE.Vector3, amount: number, spread: number): void {
    for (let i = 0; i < amount; i++) {
      const n = this.next;
      this.next = (n + 1) % this.options.count;
      this.at.set([from.x, from.y, from.z], n * 3);
      // Most are slow and a few are very fast.
      const force = 0.35 + 1.3 * this.random() ** 2;
      const any = () => (this.random() + this.random() - 1) * spread;
      this.speed.set([(speed.x + any()) * force, (speed.y + any()) * force, (speed.z + any()) * force], n * 3);
      this.age[n] = this.random() * 0.35;
      const { gush } = this.options;
      if (gush === undefined) continue;
      this.wait[n] = gush * this.random() ** 1.6;
      // Many fine ones and a few heavy ones. The heavy ones stay round.
      const heavy = this.random() ** 2.4;
      this.size[n] = 0.5 + 1.5 * heavy;
      this.tail[n] = (0.25 + 0.95 * this.random()) * (1 - 0.6 * heavy);
    }
  }

  /** `light` darkens specks that don't glow. */
  update(dt: number, light = 1): void {
    const { at, speed, age, wait, size, tail, options, ribbons } = this;
    const { colours: [young, old], life, gravity, drag, bounce, trail, width } = options;
    const slow = Math.exp(-drag * dt);
    ribbons.begin();
    for (let n = 0; n < options.count; n++) {
      if (age[n]! >= 1) continue;
      wait[n]! -= dt;
      if (wait[n]! > 0) continue;
      age[n]! += dt / life;
      if (age[n]! >= 1) continue;
      const i = n * 3;
      speed[i + 1]! -= gravity * dt;
      for (let axis = 0; axis < 3; axis++) {
        speed[i + axis]! *= slow;
        at[i + axis]! += speed[i + axis]! * dt;
      }
      if (at[i + 1]! < FLOOR && speed[i + 1]! < 0) {
        at[i + 1] = FLOOR;
        speed[i + 1]! *= -bounce;
        speed[i]! *= 0.6 * Math.sign(bounce);
        speed[i + 2]! *= 0.6 * Math.sign(bounce);
      }
      from.fromArray(at, i);
      // No streak reaches back further than where it came from.
      to.fromArray(speed, i).multiplyScalar(options.gush === undefined ? -trail : -Math.min(trail * tail[n]!, dt - wait[n]!)).add(from);
      const t = age[n]!;
      const fade = options.glowing ? 1 - t * t : light;
      ribbons.add(from, to, (young.r + (old.r - young.r) * t) * fade, (young.g + (old.g - young.g) * t) * fade, (young.b + (old.b - young.b) * t) * fade, width * size[n]! * (1 - 0.6 * t));
    }
    ribbons.end();
  }

  clear(): void {
    this.age.fill(1);
    this.ribbons.begin();
    this.ribbons.end();
  }
}

const FLOOR = 0.012;
const from = new THREE.Vector3();
const to = new THREE.Vector3();
