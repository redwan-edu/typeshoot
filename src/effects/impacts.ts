import * as THREE from 'three';
import { Burst } from '../player/burst';
import { Specks } from './specks';
import { Wave } from './wave';

/** How thick smoke and gas are. */
const SMOKE = 0.2;
const GAS = 0.24;
const MIST = 0.42;
const SPRAY = 0.3;
const DUST = 0.3;

/** What flies off where something hits or breaks: sparks, embers, blood, acid, glass, water and ash. */
export class Impacts {
  /** With reduced gore nothing bleeds: some ash flies instead. */
  bloodless = false;
  private readonly sparks = new Specks({ count: 260, glowing: true, colours: [new THREE.Color(9, 5.2, 2), new THREE.Color(3, 0.5, 0.06)], width: 0.004, trail: 0.022, life: 0.75, gravity: 9.8, drag: 0.6, bounce: 0.42 });
  private readonly blood = new Specks({ count: 620, glowing: false, colours: [new THREE.Color(0.115, 0.0036, 0.0026), new THREE.Color(0.045, 0.0014, 0.0011)], width: 0.0052, trail: 0.024, life: 1.1, gravity: 9.8, drag: 0.9, bounce: 0, gush: 0.075 });
  private readonly embers = new Burst({ count: 260, color: new THREE.Color(6, 1.7, 0.25), size: [0.018, 0.004], life: 1.5, gravity: -0.55, glowing: true, opacity: 1 });
  private readonly smoke = new Burst({ count: 240, color: new THREE.Color(0.075, 0.08, 0.082), size: [0.05, 0.42], life: 1.7, gravity: -0.32, glowing: false, opacity: SMOKE, ragged: true });
  /** Everything The Hive was full of. */
  private readonly gore = new Specks({ count: 1500, glowing: false, colours: [new THREE.Color(0.062, 0.0019, 0.0014), new THREE.Color(0.028, 0.0009, 0.0007)], width: 0.0105, trail: 0.026, life: 1.9, gravity: 9.8, drag: 0.55, bounce: 0, gush: 0.09 });
  /** Blood so fine that it hangs in the air for a moment. */
  private readonly mist = new Burst({ count: 90, color: new THREE.Color(0.075, 0.003, 0.0025), size: [0.07, 0.55], life: 0.75, gravity: 0.7, glowing: false, opacity: MIST, ragged: true });
  private readonly fumes = new Burst({ count: 160, color: new THREE.Color(0.045, 0.05, 0.018), size: [0.22, 1.3], life: 1.9, gravity: -0.25, glowing: false, opacity: GAS, ragged: true });

  /** Drops of acid, and of the dirty water on the floor. */
  private readonly acid = new Specks({ count: 260, glowing: false, colours: [new THREE.Color(0.17, 0.3, 0.022), new THREE.Color(0.075, 0.12, 0.012)], width: 0.0068, trail: 0.024, life: 1.2, gravity: 9.8, drag: 0.8, bounce: 0, gush: 0.12 });
  private readonly water = new Specks({ count: 520, glowing: false, colours: [new THREE.Color(0.2, 0.225, 0.22), new THREE.Color(0.085, 0.1, 0.098)], width: 0.0075, trail: 0.03, life: 1.25, gravity: 9.8, drag: 0.5, bounce: 0, gush: 0.05 });
  private readonly spray = new Burst({ count: 150, color: new THREE.Color(0.12, 0.135, 0.133), size: [0.16, 0.95], life: 1.15, gravity: 1.1, glowing: false, opacity: SPRAY, ragged: true });
  /** Splinters of glass that catch the light, and splinters of light itself. */
  private readonly shards = new Specks({ count: 170, glowing: true, colours: [new THREE.Color(5, 3.9, 2.6), new THREE.Color(0.35, 0.3, 0.26)], width: 0.0042, trail: 0.009, life: 1.3, gravity: 9.8, drag: 0.5, bounce: 0.35 });
  private readonly flakes = new Burst({ count: 420, color: new THREE.Color(0.105, 0.102, 0.098), size: [0.03, 0.012], life: 2.4, gravity: -0.1, glowing: false, opacity: 0.85 });
  private readonly dust = new Burst({ count: 150, color: new THREE.Color(0.085, 0.082, 0.078), size: [0.1, 0.6], life: 1.5, gravity: -0.05, glowing: false, opacity: DUST, ragged: true });

  /** Bits of plaster that come down from the ceiling, and sparks of the blue light around the train. */
  private readonly grit = new Specks({ count: 360, glowing: false, colours: [new THREE.Color(0.2, 0.19, 0.17), new THREE.Color(0.09, 0.085, 0.078)], width: 0.0095, trail: 0.007, life: 1.7, gravity: 9.8, drag: 0.4, bounce: 0.32 });
  private readonly volts = new Specks({ count: 420, glowing: true, colours: [new THREE.Color(1.6, 6.2, 8.5), new THREE.Color(0.1, 0.9, 1.7)], width: 0.0042, trail: 0.02, life: 0.7, gravity: 9.8, drag: 0.7, bounce: 0.45 });

  private readonly ring = new Wave();

  constructor(scene: THREE.Scene) {
    scene.add(this.ring.mesh, this.grit.ribbons.mesh, this.volts.ribbons.mesh);
    scene.add(this.dust.points, this.flakes.points, this.spray.points, this.water.ribbons.mesh, this.acid.ribbons.mesh, this.shards.ribbons.mesh);
    scene.add(this.fumes.points, this.mist.points, this.sparks.ribbons.mesh, this.blood.ribbons.mesh, this.gore.ribbons.mesh, this.embers.points, this.smoke.points);
  }

  /** `out` is the direction away from the surface. */
  hit(point: THREE.Vector3, out: THREE.Vector3, armour: boolean, strong: boolean): void {
    const much = strong ? 2.2 : 1;
    if (armour) {
      this.sparks.emit(point, speed.copy(out).multiplyScalar(3.4).setY(out.y * 3.4 + 1.2), Math.round(26 * much), 5.5);
      this.embers.emit(point, speed.copy(out).multiplyScalar(0.6), Math.round(3 * much), 0.4);
    } else {
      this.sparks.emit(point, speed.copy(out).multiplyScalar(1.8).setY(out.y * 1.8 + 0.9), Math.round(5 * much), 2.4);
      this.embers.emit(point, speed.copy(out).multiplyScalar(0.8).setY(0.5), Math.round(10 * much), 0.75);
      // Most of it sprays back out of the wound, some drips.
      this.drip(point, speed.copy(out).multiplyScalar(2.1).setY(out.y + 0.9), Math.round(16 * much), 2.2);
      this.drip(point, speed.set(0, -0.2, 0), Math.round(5 * much), 0.5);
    }
    this.smoke.emit(point, speed.copy(out).multiplyScalar(0.35).setY(0.3), Math.round(4 * much), 0.16);
  }

  /** Blood, or for those who don't want to see any, a little ash. */
  private drip(point: THREE.Vector3, out: THREE.Vector3, amount: number, spread: number): void {
    if (this.bloodless) this.flakes.emit(point, out.multiplyScalar(0.3), Math.ceil(amount * 0.14), spread * 0.2);
    else this.blood.emit(point, out, amount, spread);
  }

  private cloud(point: THREE.Vector3, out: THREE.Vector3, amount: number, spread: number): void {
    (this.bloodless ? this.dust : this.mist).emit(point, out, amount, spread);
  }

  /** A bullet goes in: blood and a puff of dust from the cloth, no fire. Off steel it whines away in a spray of sparks. */
  bullet(point: THREE.Vector3, out: THREE.Vector3, armour: boolean, strong: boolean): void {
    const much = strong ? 2.2 : 1;
    if (armour) this.sparks.emit(point, speed.copy(out).multiplyScalar(4.4).setY(out.y * 4.4 + 0.8), Math.round(20 * much), 3.6);
    else {
      this.drip(point, speed.copy(out).multiplyScalar(2.8).setY(out.y + 0.8), Math.round(20 * much), 1.8);
      this.drip(point, speed.set(0, -0.2, 0), Math.round(5 * much), 0.5);
      this.cloud(point, speed.copy(out).multiplyScalar(0.9).setY(0.2), 1, 0.3);
    }
    this.smoke.emit(point, speed.copy(out).multiplyScalar(0.5).setY(0.15), 1, 0.12);
  }

  /** The last shot goes right through. `from` is where it was fired. */
  kill(point: THREE.Vector3, from: THREE.Vector3): void {
    away.subVectors(point, from).setY(0).normalize();
    // Out at the back in a wide fan, up, and some of it towards you.
    this.drip(point, speed.copy(away).multiplyScalar(3.6).setY(1.5), 60, 3);
    this.drip(point, speed.set(0, 2.6, 0), 34, 2.4);
    this.drip(point, speed.copy(away).multiplyScalar(-1.5).setY(1.1), 14, 1.8);
    this.cloud(point, speed.copy(away).multiplyScalar(1.3).setY(0.4), 10, 0.8);
    this.cloud(point, speed.set(0, 0.3, 0), 5, 0.5);
  }

  /** Blood that spurts from a point. */
  bleed(point: THREE.Vector3, out: THREE.Vector3, amount: number, spread: number): void {
    this.drip(point, speed.copy(out), amount, spread);
  }

  /** A part is torn off: a gush of blood along the way it flies. */
  rip(point: THREE.Vector3, way: THREE.Vector3): void {
    this.drip(point, speed.copy(way).multiplyScalar(0.95), 58, 1.7);
    this.drip(point, speed.copy(way).multiplyScalar(-0.35).setY(1.4), 26, 1.5);
    this.cloud(point, speed.copy(way).multiplyScalar(0.4), 7, 0.6);
  }

  /** The Spitter's throat bursts open, full of acid. */
  acidBurst(point: THREE.Vector3, from: THREE.Vector3): void {
    away.subVectors(from, point).setY(0).normalize();
    this.acid.emit(point, speed.copy(away).multiplyScalar(2.4).setY(1.1), 90, 2.2);
    this.acid.emit(point, speed.set(0, -0.6, 0).addScaledVector(away, 0.5), 60, 0.9);
    this.drip(point, speed.copy(away).multiplyScalar(1.6).setY(0.8), 34, 1.8);
    for (let i = 0; i < 4; i++) this.fumes.emit(point, speed.copy(away).multiplyScalar(0.25 + i * 0.15).setY(0.25), 3, 0.3);
  }

  /** Acid boils on its chest. */
  sizzle(point: THREE.Vector3): void {
    this.fumes.emit(point, speed.set(0, 0.42, 0), 1, 0.14);
    if (Math.random() < 0.5) this.acid.emit(point, speed.set(0, 0.5, 0), 2, 0.7);
  }

  /** The Screamer's skull breaks, and what was inside leaves as light. */
  lightBurst(point: THREE.Vector3): void {
    this.shards.emit(point, speed.set(0, 2, 0), 80, 5);
    this.embers.emit(point, speed.set(0, 0.7, 0), 46, 1.9);
    this.drip(point, speed.set(0, 2.2, 0.4), 90, 3.4);
    this.cloud(point, speed.set(0, 0.5, 0), 9, 1);
  }

  /** The glass of the lamp flies apart, and what burned in it goes up in one flame. */
  glass(point: THREE.Vector3): void {
    this.shards.emit(point, speed.set(0, 2.2, 0.8), 120, 4.2);
    this.sparks.emit(point, speed.set(0, 2.6, 0), 80, 4.5);
    this.embers.emit(point, speed.set(0, 0.9, 0), 60, 1.3);
    this.smoke.emit(point, speed.set(0, 0.6, 0), 12, 0.4);
  }

  /** Something heavy falls into the water between the rails. */
  splash(point: THREE.Vector3): void {
    this.water.emit(point, speed.set(0, 4.6, 0), 130, 2.4);
    this.water.emit(point, speed.set(0, 2.2, 0), 70, 3.4);
    this.spray.emit(point, speed.set(0, 1.8, 0), 18, 0.9);
  }

  /** A wall of water that runs out over the floor in every direction. */
  wave(point: THREE.Vector3): void {
    this.ring.start(point);
    const n = 30;
    for (let i = 0; i < n; i++) {
      const angle = ((i + Math.random()) / n) * Math.PI * 2;
      const [x, z] = [Math.cos(angle), Math.sin(angle)];
      const fast = 3 + Math.random() * 2.4;
      along.set(point.x + x * 0.75, 0.06, point.z + z * 0.75);
      this.water.emit(along, speed.set(x * fast, 2.5 + Math.random() * 1.6, z * fast), 12, 0.9);
      this.spray.emit(along, speed.set(x * fast * 0.75, 0.9, z * fast * 0.75), 3, 0.4);
    }
  }

  /** The Hive bursts: jets of blood in every direction, a fountain up to the ceiling, and a red wave over the floor. `eye` is yours. */
  erupt(point: THREE.Vector3, eye: THREE.Vector3): void {
    this.ring.start(point, true);
    const n = 34;
    for (let i = 0; i < n; i++) {
      const angle = ((i + Math.random()) / n) * Math.PI * 2;
      const up = Math.random();
      const fast = 3.4 + Math.random() * 3.6;
      const flat = Math.cos(up * 1.25);
      along.set(Math.cos(angle) * flat, Math.sin(up * 1.25), Math.sin(angle) * flat);
      this.gore.emit(away.copy(point).addScaledVector(along, 0.3), speed.copy(along).multiplyScalar(fast).add(UP), 25, 0.7);
      if (i % 2 === 0) this.mist.emit(away, speed.copy(along).multiplyScalar(1.5), 2, 0.4);
    }
    this.gore.emit(point, speed.set(0, 6.4, 0), 330, 2.5);
    // Some of it comes straight at you.
    along.subVectors(eye, point).normalize();
    this.gore.emit(point, speed.copy(along).multiplyScalar(5).add(UP), 160, 2);
    this.blood.emit(point, speed.set(0, 3.4, 0), 420, 6);
    this.mist.emit(point, speed.set(0, 1.1, 0), 22, 1.3);
  }

  /** A flake of ash comes off, sometimes still glowing. */
  crumble(point: THREE.Vector3): void {
    this.flakes.emit(point, speed.set(0.1, 0.38, 0.05), 3, 0.3);
    if (Math.random() < 0.3) this.embers.emit(point, speed.set(0.05, 0.4, 0), 1, 0.25);
    if (Math.random() < 0.16) this.dust.emit(point, speed.set(0, 0.2, 0), 1, 0.1);
  }

  /** Dust shaken out of the tiles by something very heavy. */
  thump(point: THREE.Vector3, force: number): void {
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + Math.random();
      this.dust.emit(along.copy(point).setY(0.08), speed.set(Math.cos(angle) * 1.5 * force, 0.25, Math.sin(angle) * 1.5 * force), 2, 0.25);
    }
  }

  /** The shaking ground loosens plaster and dust above this place. */
  loosen(point: THREE.Vector3, force: number): void {
    this.grit.emit(point, speed.set(0, -0.6, 0), Math.round(9 * force), 0.9);
    this.dust.emit(point, speed.set(0, -1.5, 0), Math.ceil(2 * force), 0.35);
  }

  /** Blue sparks fly from here. */
  volt(point: THREE.Vector3, way: THREE.Vector3, amount: number, spread: number): void {
    this.volts.emit(point, way, amount, spread);
  }

  /** Something hard scrapes over the side of the train. */
  grind(point: THREE.Vector3, way: THREE.Vector3): void {
    this.sparks.emit(point, way, 5, 3.4);
    this.volts.emit(point, way, 5, 4.2);
  }

  /** A Bloater lets go of everything it was swollen with. */
  gas(point: THREE.Vector3): void {
    // Jets in all directions instead of one round cloud.
    for (let i = 0; i < 9; i++) {
      const angle = (i + Math.random()) * 0.7;
      const fast = 0.7 + Math.random() * 1.6;
      this.fumes.emit(point, speed.set(Math.cos(angle) * fast, 0.2 + Math.random() * 1.1, Math.sin(angle) * fast), 9, 0.4);
    }
    this.drip(point, speed.set(0, 2, 0.6), 230, 4);
    this.acid.emit(point, speed.set(0, 1.6, 0.4), 70, 3.6);
    this.cloud(point, speed.set(0, 0.6, 0), 26, 2.2);
  }

  /** A letter burns off the forehead, `far` metres from your eye. Close by, no sparks fly in your face. */
  letter(point: THREE.Vector3, size: number, far: number): void {
    const room = Math.min(1, Math.max(0, (far - 1.6) / 2.4));
    this.sparks.emit(point, speed.set(0, 0.6, 0.7 * room), Math.round(7 * room), 1.5);
    this.embers.emit(point, speed.set(0, 0.35, 0.12 * room), 6, 0.2 + size * 2 * room);
  }

  /** A burn mark that is still hot. */
  smoulder(point: THREE.Vector3): void {
    this.smoke.emit(point, speed.set(0, 0.34, 0.03), 1, 0.05);
    if (Math.random() < 0.2) this.embers.emit(point, speed.set(0, 0.3, 0.1), 1, 0.12);
  }

  /** `scale` is how many pixels one metre covers at a distance of one metre. `light` from 0 to 1: smoke can't be seen in the dark. */
  update(dt: number, scale: number, light: number): void {
    this.smoke.opacity = SMOKE * light;
    this.fumes.opacity = GAS * light;
    this.ring.update(dt);
    this.dust.opacity = DUST * light;
    this.spray.opacity = SPRAY * light;
    this.flakes.opacity = 0.85 * light;
    for (const plain of [this.acid, this.water, this.grit]) plain.update(dt, 0.1 + 0.9 * light);
    this.volts.update(dt);
    for (const part of [this.dust, this.spray, this.flakes]) part.update(dt, scale);
    this.shards.update(dt);
    this.sparks.update(dt);
    this.mist.opacity = MIST * light;
    this.blood.update(dt, 0.1 + 0.9 * light);
    this.gore.update(dt, 0.1 + 0.9 * light);
    this.mist.update(dt, scale);
    this.embers.update(dt, scale);
    this.smoke.update(dt, scale);
    this.fumes.update(dt, scale);
  }

  clear(): void {
    for (const part of [this.sparks, this.blood, this.gore, this.mist, this.embers, this.smoke, this.fumes, this.acid, this.water, this.spray, this.shards, this.flakes, this.dust, this.grit, this.volts, this.ring]) part.clear();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const speed = new THREE.Vector3();
const away = new THREE.Vector3();
const along = new THREE.Vector3();
