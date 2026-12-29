import * as THREE from 'three';
import { POISON } from '../config/tuning';
import type { Glob } from '../core/simulation';
import { Specks } from '../effects/specks';
import { Burst } from '../player/burst';
import { smooth } from '../player/motion';
import { BURSTS_AT, WALL_AT } from './shieldWall';

/** Four in the hands and four on their way. */
const MOST = 8;
/** Size of a lump, in metres from its middle. */
const SIZE = 0.125;
/** Where a lump lands: just behind the barricade, at the height of your chest. */
const LANDS = { y: 1.72, z: 0.75 } as const;
/** How high it flies above the straight line. */
const ARC = 0.75;
/** How thick the fumes are. */
const FUMES = 0.2;

interface Flight {
  readonly mesh: THREE.Mesh;
  readonly from: THREE.Vector3;
  readonly before: THREE.Vector3;
  /** Makes each wobble in its own way. */
  readonly own: number;
}

/** Yellow poison: lumps that grow in The Hive's hands and fly at you, and all the drops that come off them. */
export class PoisonView {
  private readonly lumps: readonly THREE.Mesh[];
  private readonly flights = new Map<number, Flight>();
  private readonly drops = new Specks({ count: 900, glowing: false, colours: [new THREE.Color(0.2, 0.142, 0.012), new THREE.Color(0.1, 0.07, 0.006)], width: 0.0095, trail: 0.017, life: 1.15, gravity: 9.8, drag: 0.7, bounce: 0, gush: 0.05 });
  /** What they vomit over you: thick, close by and a lot of it. */
  private readonly gush = new Specks({ count: 1700, glowing: false, colours: [new THREE.Color(0.046, 0.031, 0.003), new THREE.Color(0.028, 0.019, 0.002)], width: 0.0062, trail: 0.03, life: 0.62, gravity: 9.8, drag: 0.4, bounce: 0, gush: 0.03 });
  private readonly fumes = new Burst({ count: 130, color: new THREE.Color(0.12, 0.1, 0.022), size: [0.14, 0.85], life: 1.5, gravity: -0.22, glowing: false, opacity: FUMES, ragged: true });
  private time = 0;
  /** How far a wall stands in its way, 0 to 1. */
  private stopped = 0;

  constructor(scene: THREE.Scene) {
    const material = new THREE.MeshStandardMaterial({ color: 0x5e4a10, emissive: 0x2a1e02, emissiveIntensity: 0.6, roughness: 0.18 });
    const shape = lumpy();
    this.lumps = Array.from({ length: MOST }, () => {
      const lump = new THREE.Mesh(shape, material);
      lump.visible = false;
      return lump;
    });
    scene.add(...this.lumps, this.drops.ribbons.mesh, this.gush.ribbons.mesh, this.fumes.points);
  }

  /** `handOf` finds the hand that holds a lump. `wall` tells whether a shield stands. `scale` is how many pixels one metre covers at a distance of one metre, `light` runs from 0 to 1. */
  update(globs: readonly Glob[], handOf: (glob: Glob, out: THREE.Vector3) => boolean, wall: boolean, dt: number, scale: number, light: number): void {
    this.time += dt;
    this.stopped += ((wall ? 1 : 0) - this.stopped) * (1 - Math.exp(-dt * 12));
    for (const [id, { mesh }] of this.flights) {
      if (globs.some((g) => g.id === id)) continue;
      mesh.visible = false;
      this.flights.delete(id);
    }
    for (const glob of globs) this.move(glob, handOf, dt);
    this.drops.update(dt, 0.12 + 0.88 * light);
    this.gush.update(dt, 0.12 + 0.88 * light);
    this.fumes.opacity = FUMES * light;
    this.fumes.update(dt, scale);
  }

  private move(glob: Glob, handOf: (glob: Glob, out: THREE.Vector3) => boolean, dt: number): void {
    const { warning, travel } = POISON;
    const flight = this.flights.get(glob.id) ?? this.take(glob);
    if (!flight) return;
    const { mesh, from, before, own } = flight;
    const age = warning + travel - glob.timeLeft;
    // It comes up out of the throat first.
    const grown = smooth(0.1, 0.5, age);
    before.copy(mesh.position);
    if (glob.timeLeft > travel) {
      if (handOf(glob, from)) mesh.position.copy(from);
    } else {
      const t = 1 - glob.timeLeft / travel;
      mesh.position.lerpVectors(from, to.set(glob.x, THREE.MathUtils.lerp(LANDS.y, BURSTS_AT, this.stopped), THREE.MathUtils.lerp(LANDS.z, WALL_AT - 0.08, this.stopped)), t).y += Math.sin(Math.PI * t) * ARC;
    }
    mesh.visible = grown > 0.02 && dt >= 0;
    if (dt <= 0) return;
    speed.subVectors(mesh.position, before).divideScalar(dt);
    const fast = glob.timeLeft > travel ? 0 : Math.min(1, speed.length() / 9);
    // Something soft: it wobbles, and is drawn out along its way.
    const wobble = Math.sin(this.time * 23 + own) * 0.13;
    mesh.scale.set(1 + wobble, 1 - wobble, 1 + 0.55 * fast).multiplyScalar(grown);
    if (fast > 0) mesh.lookAt(to.copy(mesh.position).add(speed));
    else mesh.rotation.set(this.time * 1.3 + own, own, 0);
    if (fast > 0) {
      this.drops.emit(mesh.position, speed.multiplyScalar(0.55), 5, 1.3);
      if (Math.random() < 0.4) this.fumes.emit(mesh.position, speed.multiplyScalar(0.15), 1, 0.1);
    } else if (Math.random() < dt * 34 * grown) this.drops.emit(mesh.position, speed.set(0, -0.4, 0), 2, 0.25);
  }

  private take(glob: Glob): Flight | null {
    const mesh = this.lumps.find((lump) => ![...this.flights.values()].some((f) => f.mesh === lump));
    if (!mesh) return null;
    const flight = { mesh, from: new THREE.Vector3(), before: new THREE.Vector3(), own: glob.id * 2.4 };
    this.flights.set(glob.id, flight);
    return flight;
  }

  /** A lump bursts on the walkway, or on you. */
  splash(x: number): void {
    this.drops.emit(at.set(x, LANDS.y - 0.12, LANDS.z - 0.15), speed.set(0, 1.5, -0.3), 60, 3.1);
    this.drops.emit(at, speed.set(0, -0.8, 0), 26, 1.4);
    this.fumes.emit(at, speed.set(0, 0.3, -0.15), 13, 0.5);
  }

  /** A lump bursts on a shield, and most of it is thrown back. */
  bounce(x: number): void {
    this.drops.emit(at.set(x, BURSTS_AT, WALL_AT - 0.06), speed.set(0, 1.1, -1.7), 64, 2.9);
    this.drops.emit(at, speed.set(0, -0.6, -0.3), 26, 1.2);
    this.fumes.emit(at, speed.set(0, 0.25, -0.6), 10, 0.5);
  }

  /** A drop runs off a shield. */
  drip = (from: THREE.Vector3, how: THREE.Vector3, amount: number): void => this.drops.emit(from, how, amount, 0.14);

  /** It pours out of a mouth. `way` is where to, `force` from 0 to 1. */
  pour(mouth: THREE.Vector3, way: THREE.Vector3, force: number): void {
    this.gush.emit(mouth, speed.copy(way).multiplyScalar(1.4 + 2.4 * force), Math.ceil(20 * force), 0.6);
    if (Math.random() < 0.012 * force) this.fumes.emit(mouth, speed.multiplyScalar(0.2), 1, 0.15);
  }

  clear(): void {
    for (const { mesh } of this.flights.values()) mesh.visible = false;
    this.flights.clear();
    this.drops.clear();
    this.gush.clear();
    this.fumes.clear();
  }
}

/** A ball that is not quite round. */
function lumpy(): THREE.BufferGeometry {
  const shape = new THREE.IcosahedronGeometry(SIZE, 5);
  const places = shape.getAttribute('position');
  for (let i = 0; i < places.count; i++) {
    at.fromBufferAttribute(places, i).normalize();
    const bump = Math.sin(at.x * 5 + 1) * Math.sin(at.y * 6 + 2) * Math.sin(at.z * 5) * 0.2 + Math.sin(at.x * 11 + at.y * 9 + at.z * 7) * 0.03;
    at.multiplyScalar(SIZE * (1 + bump));
    places.setXYZ(i, at.x, at.y, at.z);
  }
  shape.computeVertexNormals();
  return shape;
}

const to = new THREE.Vector3();
const at = new THREE.Vector3();
const speed = new THREE.Vector3();
