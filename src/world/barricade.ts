import * as THREE from 'three';
import { PLAYER } from '../config/tuning';

/** Materials that the barricade is made of. */
const MADE_OF = /^things__(rust|steel|train_dark|yellow|seat|wood)$/;
/** Where it stands, in metres. The beams at both ends of the walkway are not a part of it. */
const BOX = { x: 5.05, y: 1.42, z: 0.56 } as const;
/** Anything smaller than this hangs on the big piece next to it: nails, hinges, barbs. */
const BIG = 0.8;
/** The Hive takes everything along that is this close to its middle. */
const WIDE = 1.75;
const STEP = 1 / 120;

/** One piece of the barricade: a sheet, a board, half of a ticket gate. */
interface Piece {
  readonly group: THREE.Group;
  readonly middle: THREE.Vector3;
  readonly size: THREE.Vector3;
  readonly at: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  readonly speed: THREE.Vector3;
  readonly axis: THREE.Vector3;
  spin: number;
  flies: boolean;
}

/** Triangles of one mesh, once with the pieces that can break off and once without them. */
interface Split {
  readonly mesh: THREE.Mesh;
  readonly whole: THREE.BufferAttribute;
  /** For each piece the corners of its triangles. */
  readonly parts: ReadonlyMap<number, number[]>;
}

/**
 * What stands between you and them. In the model it is a part of the station. Here it is taken apart into the pieces it
 * was built of, so that they can rattle, and fly apart when The Hive breaks through. Until then it costs nothing.
 */
export class Barricade {
  readonly group = new THREE.Group();
  private readonly pieces: readonly Piece[];
  private readonly splits: readonly Split[];
  /** Pieces that move by themselves now. */
  private apart = new Set<number>();
  private broken = false;
  private left = 0;

  constructor(station: THREE.Object3D, private readonly random: () => number = Math.random) {
    const meshes: THREE.Mesh[] = [];
    station.traverse((o) => {
      if (o instanceof THREE.Mesh && partOf(o)) meshes.push(o);
    });
    const lumps = meshes.flatMap((mesh) => takeApart(mesh).filter(({ box }) => {
      box.getCenter(point);
      return Math.abs(point.x) < BOX.x && box.max.y < BOX.y && box.min.y > -0.1 && Math.abs(point.z) < BOX.z;
    }).map((lump) => ({ mesh, ...lump })));
    const big = lumps.filter(({ box }) => box.getSize(point).length() > BIG);
    const splits = new Map<THREE.Mesh, Map<number, number[]>>(meshes.map((mesh) => [mesh, new Map()]));
    const nearest = (box: THREE.Box3) => {
      const middle = box.getCenter(new THREE.Vector3());
      const far = big.map((other) => other.box.distanceToPoint(middle) + 0.02 * Math.abs(other.box.getCenter(point).x - middle.x));
      return far.indexOf(Math.min(...far));
    };
    for (const lump of lumps) {
      const own = big.indexOf(lump);
      const piece = own >= 0 ? own : nearest(lump.box);
      const corners = splits.get(lump.mesh)!;
      // Not a spread: a piece can have more corners than a function takes.
      const all = corners.get(piece) ?? [];
      for (const corner of lump.corners) all.push(corner);
      corners.set(piece, all);
    }
    this.splits = [...splits].filter(([, parts]) => parts.size > 0).map(([mesh, parts]) => ({ mesh, parts, whole: mesh.geometry.index! }));
    this.pieces = big.map(({ box }, i) => {
      const group = new THREE.Group();
      group.visible = group.matrixAutoUpdate = false;
      for (const { mesh, parts } of this.splits) {
        const corners = parts.get(i);
        if (!corners) continue;
        const shape = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) shape.setAttribute(name, attribute);
        shape.setIndex(corners);
        const part = new THREE.Mesh(shape, mesh.material);
        part.receiveShadow = true;
        part.frustumCulled = part.matrixAutoUpdate = false;
        group.add(part);
      }
      this.group.add(group);
      return {
        group, middle: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()), at: new THREE.Vector3(), turn: new THREE.Quaternion(),
        speed: new THREE.Vector3(), axis: new THREE.Vector3(1, 0, 0), spin: 0, flies: false,
      };
    });
  }

  /** How many pieces it can fall into. */
  get count(): number {
    return this.pieces.length;
  }

  /** Hands shake it here. `force` runs from 0 to 1. */
  rattle(x: number, force: number, time: number): void {
    if (this.broken) return;
    if (force <= 0) {
      if (this.apart.size > 0) this.restore();
      return;
    }
    this.pieces.forEach(({ middle, size }, i) => {
      if (size.x < 4 && Math.abs(middle.x - x) < WIDE) this.apart.add(i);
    });
    this.hideWhole();
    for (const i of this.apart) {
      const { group, middle } = this.pieces[i]!;
      const near = 1 - 0.6 * Math.min(1, Math.abs(middle.x - x) / WIDE);
      const by = force * near;
      // It leans back and forth on its foot.
      turn.setFromEuler(euler.set(by * (0.035 * Math.sin(time * 23) + 0.02 * Math.sin(time * 41 + i) + 0.05), 0, by * 0.016 * Math.sin(time * 31 + i * 2)));
      around(group, point.set(middle.x, 0, middle.z), turn, at.set(0, by * 0.012 * Math.abs(Math.sin(time * 37 + i)), 0));
    }
  }

  /** Everything around x flies towards you. `eyes` is where you stand. */
  smash(x: number, eyes: number): void {
    this.broken = true;
    const any = () => this.random() * 2 - 1;
    this.pieces.forEach((piece, i) => {
      const { middle, size, speed } = piece;
      const off = middle.x - x;
      const long = size.x > 4;
      if (!long && Math.abs(off) > WIDE) return;
      this.apart.add(i);
      piece.flies = true;
      piece.at.set(0, 0, 0);
      piece.turn.identity();
      const hard = 1 - 0.55 * Math.min(1, Math.abs(off) / WIDE);
      const heavy = Math.min(1, size.x * size.y);
      speed.set(off * 1.5 + any() * 0.9, (2.3 + 1.7 * this.random()) * hard, (4.6 - 1.4 * heavy + 1.6 * any()) * hard);
      // Nothing stays in front of your eyes.
      const beside = Math.sign(middle.x - eyes || any());
      if (Math.abs(middle.x - eyes) < 1.2) speed.x += beside * (1.5 + this.random());
      piece.axis.set(1 + any() * 0.5, any() * 0.6, any() * 0.7).normalize();
      piece.spin = (3 + 5 * this.random()) * hard;
      if (long) {
        // The pipe that ran through all of it is too long to fly.
        speed.set(any() * 0.3, 0.4, 1.3);
        piece.axis.set(0, 0.6, 0.8 * any()).normalize();
        piece.spin = 0.35;
      }
    });
    this.hideWhole();
  }

  update(dt: number): void {
    if (!this.broken) return;
    this.left = Math.min(this.left + dt, 0.05);
    for (; this.left >= STEP; this.left -= STEP) for (const piece of this.pieces) if (piece.flies) this.fly(piece);
    for (const { group, middle, turn: turned, at: moved, flies } of this.pieces) if (flies) around(group, middle, turned, moved);
  }

  private fly(piece: Piece): void {
    const { at: moved, middle, size, speed } = piece;
    speed.y -= 9.8 * STEP;
    moved.addScaledVector(speed, STEP);
    piece.turn.premultiply(turn.setFromAxisAngle(piece.axis, piece.spin * STEP));
    const [y, z] = [middle.y + moved.y, middle.z + moved.z];
    // Half as high as its longest side now stands up.
    const high = 0.5 * (Math.abs(point.set(size.x, 0, 0).applyQuaternion(piece.turn).y) + Math.abs(point.set(0, size.y, 0).applyQuaternion(piece.turn).y)) + 0.03;
    const floor = (z > 0.35 ? PLAYER.walkwayHeight : 0) + Math.min(high, 0.75);
    if (y >= floor || speed.y > 0) return;
    moved.y += (floor - y) * 0.3;
    const hard = -speed.y;
    speed.multiplyScalar(0.72).y = hard > 0.8 ? hard * 0.24 : 0;
    piece.spin *= 0.8;
    if (hard > 0.8 || speed.lengthSq() + piece.spin ** 2 > 0.02) return;
    piece.flies = Math.abs(floor - y) > 0.01;
  }

  /** As if nothing had happened. */
  restore(): void {
    this.broken = false;
    this.apart.clear();
    for (const piece of this.pieces) {
      piece.flies = piece.group.visible = false;
    }
    for (const { mesh, whole } of this.splits) mesh.geometry.setIndex(whole);
  }

  /** Takes the pieces that move by themselves out of the station's own meshes. */
  private hideWhole(): void {
    let changed = false;
    this.pieces.forEach(({ group }, i) => {
      if (group.visible === this.apart.has(i)) return;
      group.visible = this.apart.has(i);
      changed = true;
    });
    if (!changed) return;
    for (const { mesh, whole, parts } of this.splits) {
      const gone = new Set<number>();
      for (const i of this.apart) for (const corner of parts.get(i) ?? []) gone.add(corner);
      if (gone.size === 0) continue;
      const rest: number[] = [];
      for (let i = 0; i < whole.count; i += 3) if (!gone.has(whole.getX(i))) rest.push(whole.getX(i), whole.getX(i + 1), whole.getX(i + 2));
      mesh.geometry.setIndex(rest);
    }
  }
}

function partOf(mesh: THREE.Mesh): boolean {
  let named: THREE.Object3D | null = mesh;
  while (named && !named.name.includes('__')) named = named.parent;
  return named !== null && MADE_OF.test(named.name);
}

/** Finds everything in a mesh that hangs together. Points at the same place count as one. */
function takeApart(mesh: THREE.Mesh): { readonly corners: number[]; readonly box: THREE.Box3 }[] {
  const { index } = mesh.geometry;
  const places = mesh.geometry.getAttribute('position');
  if (!index) return [];
  const known = new Map<string, number>();
  const same = new Int32Array(places.count);
  for (let i = 0; i < places.count; i++) {
    const key = `${Math.round(places.getX(i) * 1500)},${Math.round(places.getY(i) * 1500)},${Math.round(places.getZ(i) * 1500)}`;
    const first = known.get(key) ?? i;
    known.set(key, first);
    same[i] = first;
  }
  const leader = Int32Array.from(same);
  const find = (i: number): number => {
    while (leader[i] !== i) i = leader[i] = leader[leader[i]!]!;
    return i;
  };
  for (let i = 0; i < index.count; i += 3) {
    const a = find(same[index.getX(i)]!);
    leader[find(same[index.getX(i + 1)]!)] = a;
    leader[find(same[index.getX(i + 2)]!)] = a;
  }
  const lumps = new Map<number, { corners: number[]; box: THREE.Box3 }>();
  for (let i = 0; i < index.count; i++) {
    const corner = index.getX(i);
    const own = find(same[corner]!);
    const lump = lumps.get(own) ?? { corners: [], box: new THREE.Box3() };
    lumps.set(own, lump);
    lump.corners.push(corner);
    lump.box.expandByPoint(point.fromBufferAttribute(places, corner).applyMatrix4(mesh.matrixWorld));
  }
  return [...lumps.values()];
}

/** Turns a group round a point, and moves it. */
function around(group: THREE.Group, middle: THREE.Vector3, turned: THREE.Quaternion, moved: THREE.Vector3): void {
  group.matrix.makeTranslation(middle.x + moved.x, middle.y + moved.y, middle.z + moved.z).multiply(matrix.makeRotationFromQuaternion(turned)).multiply(matrix.makeTranslation(-middle.x, -middle.y, -middle.z));
  group.updateMatrixWorld(true);
}

const point = new THREE.Vector3();
const at = new THREE.Vector3();
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const matrix = new THREE.Matrix4();
