import * as THREE from 'three';
import { ATTACKS, POISON, type AttackKind } from '../config/tuning';
import { joined } from '../core/shield';
import type { Area, Shield } from '../core/shield';
import type { Attack, Glob } from '../core/simulation';
import { Burst } from '../player/burst';
import { DangerMarks, type Danger } from './dangerMarks';
import { BURSTS_AT, ShieldWalls, WALL_AT, wordPlace } from './shieldWall';

/** Yellow can be stopped with a word: poison, and the lamp. From a Brute you have to step aside. */
const YELLOW = new THREE.Color(1.25, 0.82, 0.06);
const COLOURS: Record<AttackKind, THREE.Color> = {
  spit: YELLOW,
  lunge: new THREE.Color(1.9, 0.22, 0.1),
  swing: YELLOW,
};
/** Where acid lands: just behind the barricade, at chest height. */
const LANDING_HEIGHT = 1.72;
/** Middle of the word at the top of a yellow mark. */
const WORD_HEIGHT = 2.66;

/** What a wall stands against: the acid of a Spitter, the poison of The Hive, or The Conductor's lamp. */
export type Against = 'acid' | 'poison' | 'lamp';
/** What that looks like on the wall. Nothing stays on it of a lamp. */
const LEAVES: Record<Against, THREE.Color | null> = { acid: new THREE.Color(0.026, 0.07, 0.003), poison: new THREE.Color(0.062, 0.04, 0.002), lamp: null };

/** The visor's danger marks on the walkway, the walls that they turn into, and the acid on its way to you. */
export class AttackView {
  readonly marks = new DangerMarks();
  /** Poison that runs down the wall drips off. `acid` tells whose it is. */
  onDrip: ((at: THREE.Vector3, speed: THREE.Vector3, amount: number) => void) | null = null;
  private against: Against = 'acid';
  private readonly walls = new ShieldWalls((at, speed, amount) => (this.against === 'acid' ? this.drops.emit(at, speed, amount, 0.12) : this.onDrip?.(at, speed, amount)));
  private readonly acid: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private readonly drops = new Burst({ count: 160, color: new THREE.Color(0.42, 0.85, 0.08), size: [0.05, 0.012], life: 0.6, gravity: 7, glowing: false, opacity: 0.9 });
  private readonly fumes = new Burst({ count: 60, color: new THREE.Color(0.28, 0.42, 0.12), size: [0.12, 0.7], life: 1.4, gravity: -0.25, glowing: false, opacity: 0.16 });
  private readonly splinters = new Burst({ count: 90, color: new THREE.Color(0.16, 0.12, 0.09), size: [0.035, 0.02], life: 0.8, gravity: 8, glowing: false, opacity: 1 });
  private readonly sparks = new Burst({ count: 90, color: new THREE.Color(6, 2.4, 0.6), size: [0.024, 0.006], life: 0.5, gravity: 6, glowing: true, opacity: 1 });
  /** Where the word of the shield stands. */
  readonly wordAt = new THREE.Vector3();
  /** How far a wall stands in the way of what flies, 0 to 1. */
  private stopped = 0;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.acid = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({ color: 0x9fd43a, emissive: 0x4f8f0a, emissiveIntensity: 1.6, roughness: 0.12 }));
    this.acid.visible = false;
    this.marks.group.add(this.walls.group);
    scene.add(this.marks.group, this.acid, ...this.bursts.map((b) => b.points));
  }

  private get bursts(): Burst[] {
    return [this.drops, this.fumes, this.splinters, this.sparks];
  }

  update({ attack, globs, shield }: { readonly attack: Attack | null; readonly globs: readonly Glob[]; readonly shield: Shield | null }, playerX: number, mouth: THREE.Vector3 | null, dt: number, pixelsPerMetre: number): void {
    this.time += dt;
    this.acid.visible = false;
    const dangers: Danger[] = [];
    const safe = shield?.up === true;
    this.stopped += ((safe ? 1 : 0) - this.stopped) * (1 - Math.exp(-dt * 12));
    if (attack) {
      const { warning, travel } = ATTACKS[attack.kind];
      if (!safe || attack.kind === 'lunge') dangers.push({ low: attack.low, high: attack.high, colour: COLOURS[attack.kind], charge: 1 - attack.timeLeft / (warning + travel) });
      if (attack.kind === 'spit' && attack.timeLeft < travel && mouth) this.fly(attack, mouth, 1 - attack.timeLeft / travel);
      else if (attack.kind === 'spit' && mouth) this.from.copy(mouth);
    }
    if (globs.length > 0 && !safe) {
      const charge = 1 - Math.min(...globs.map((g) => g.timeLeft)) / (POISON.warning + POISON.travel);
      const half = POISON.width / 2;
      dangers.push(...joined(globs.map(({ x }) => ({ low: x - half, high: x + half }))).map((area) => ({ ...area, colour: YELLOW, charge })));
    }
    this.marks.update(dangers, playerX, dt);
    this.walls.update(dt);
    // Its word stands at the top of the mark that you are in, or nearest to.
    const yellow = dangers.filter(({ colour }) => colour === YELLOW).map((area) => ({ area, away: Math.max(area.low - playerX, playerX - area.high) })).sort((a, b) => a.away - b.away)[0];
    if (yellow) this.wordAt.set(wordPlace(yellow.area, playerX), WORD_HEIGHT, WALL_AT);
    for (const burst of this.bursts) burst.update(dt, pixelsPerMetre);
  }

  private fly(attack: Attack, mouth: THREE.Vector3, t: number): void {
    const { acid, from, to } = this;
    if (t < 0.1) from.copy(mouth);
    to.set(attack.x, THREE.MathUtils.lerp(LANDING_HEIGHT, BURSTS_AT, this.stopped), THREE.MathUtils.lerp(0.75, WALL_AT - 0.08, this.stopped));
    acid.visible = true;
    acid.position.lerpVectors(from, to, t);
    acid.position.y += Math.sin(Math.PI * t) * 0.55;
    // A wobbling lump, stretched along its way.
    const wobble = Math.sin(this.time * 45) * 0.18;
    acid.scale.set(1 + wobble, 1 - wobble, 1.5).multiplyScalar(0.7 + 0.5 * t);
    speed.copy(to).sub(from).multiplyScalar(0.5);
    this.drops.emit(acid.position, speed, 3, 0.7);
  }

  /** The yellow marks become blue walls. */
  raise(areas: readonly Area[], against: Against, playerX: number): void {
    this.against = against;
    this.walls.raise(areas, LEAVES[against], playerX);
  }

  /** Poison bursts on a wall, or the lamp strikes it and throws sparks. */
  stop(x: number): void {
    this.walls.hit(x, BURSTS_AT);
    if (this.against === 'lamp') {
      this.sparks.emit(spot.set(x, BURSTS_AT, WALL_AT - 0.1), speed.set(0, 1.1, -2.4), 80, 3.4);
      return;
    }
    if (this.against !== 'acid') return;
    this.drops.emit(spot.set(x, BURSTS_AT, WALL_AT - 0.06), speed.set(0, 0.9, -1.5), 60, 2.4);
    this.fumes.emit(spot, speed.set(0, 0.3, -0.5), 16, 0.5);
  }

  /** The walls have done their work. */
  lower(): void {
    this.walls.lower();
  }

  /** Something has hit the spot it was aimed at. */
  land(kind: AttackKind, x: number): void {
    if (kind === 'spit') {
      this.drops.emit(spot.set(x, LANDING_HEIGHT - 0.1, 0.6), speed.set(0, 1.2, 0.2), 70, 2.6);
      this.fumes.emit(spot, speed.set(0, 0.35, -0.1), 26, 0.5);
      return;
    }
    const wide = kind === 'swing' ? 1.6 : 0.5;
    for (let i = 0; i < 6; i++) {
      spot.set(x + (i / 5 - 0.5) * 2 * wide, 1.05, 0.05);
      this.splinters.emit(spot, speed.set(0, 2.2, 1.1), 12, 1.6);
      if (kind === 'swing') this.sparks.emit(spot, speed.set(Math.sign(x) * -3, 1.5, 0.8), 14, 2);
    }
  }

  clear(): void {
    this.marks.clear();
    this.walls.clear();
    for (const burst of this.bursts) burst.clear();
  }
}

const spot = new THREE.Vector3();
const speed = new THREE.Vector3();
