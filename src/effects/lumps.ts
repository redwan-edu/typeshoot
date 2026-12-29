import * as THREE from 'three';
import { PILLARS, PLATFORM, PLAYER } from '../config/tuning';

/** Most pieces of flesh at the same time. The oldest makes room. */
export const LUMPS = 90;
/** Seconds after which one lies still for good. */
const RESTS = 5;
/** The side of the barricade that faces the platform. */
const BARRICADE = -0.2;

interface Lump {
  time: number;
  readonly at: THREE.Vector3;
  readonly speed: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  readonly axis: THREE.Vector3;
  spin: number;
  readonly size: THREE.Vector3;
  still: boolean;
}

/** Pieces of flesh that fly out of a body, and stay where they fall until the run is over. */
export class Lumps {
  readonly mesh: THREE.InstancedMesh;
  private readonly all: Lump[] = [];

  constructor(scene: THREE.Scene, private readonly random: () => number = Math.random) {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0 });
    this.mesh = new THREE.InstancedMesh(torn(), material, LUMPS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** `amount` pieces leave a point, mostly along `way`, whose length is the speed. `spread` is the random part of it. */
  throw(from: THREE.Vector3, way: THREE.Vector3, amount: number, spread: number): void {
    const any = () => this.random() * 2 - 1;
    for (let i = 0; i < amount; i++) {
      if (this.all.length >= LUMPS) this.all.shift();
      // Many small ones, and a few as big as a fist.
      const big = 0.022 + 0.055 * this.random() ** 2.6;
      this.all.push({
        time: 0, at: from.clone().add(moved.set(any(), any(), any()).multiplyScalar(0.12)),
        speed: new THREE.Vector3(way.x + any() * spread, way.y + any() * spread * 0.8, way.z + any() * spread),
        turn: new THREE.Quaternion().setFromAxisAngle(UP, any() * 3), axis: new THREE.Vector3(any(), any(), any() + 0.01).normalize(), spin: 6 + this.random() * 16,
        size: new THREE.Vector3(big * (0.7 + 0.8 * this.random()), big * (0.5 + 0.4 * this.random()), big * (0.8 + 1.1 * this.random())), still: false,
      });
    }
  }

  update(dt: number): void {
    const { all, mesh } = this;
    let moves = mesh.count !== all.length;
    for (const lump of all) {
      if (lump.still || dt <= 0) continue;
      moves = true;
      this.fly(lump, dt);
    }
    mesh.visible = all.length > 0;
    if (!moves) return;
    mesh.count = all.length;
    all.forEach(({ at, turn, size }, i) => mesh.setMatrixAt(i, matrix.compose(at, turn, size)));
    mesh.instanceMatrix.needsUpdate = true;
  }

  private fly(lump: Lump, dt: number): void {
    const { at, speed, size } = lump;
    lump.time += dt;
    const before = at.z;
    speed.y -= 9.8 * dt;
    at.addScaledVector(speed, dt);
    lump.turn.premultiply(turning.setFromAxisAngle(lump.axis, lump.spin * dt));
    for (const { x, distance, halfSize } of PILLARS) {
      const [dx, dz] = [at.x - x, at.z + distance];
      const [ox, oz] = [halfSize - Math.abs(dx), halfSize - Math.abs(dz)];
      if (ox <= 0 || oz <= 0) continue;
      // It slaps against the pillar and slides down.
      if (ox < oz) at.x += Math.sign(dx) * ox;
      else at.z += Math.sign(dz) * oz;
      speed.x = speed.z = 0;
    }
    if (at.x > PLATFORM.right - 0.05) {
      at.x = PLATFORM.right - 0.05;
      speed.x = 0;
    }
    if (at.y < 1.05 && before <= BARRICADE && at.z > BARRICADE) {
      at.z = BARRICADE;
      speed.z = 0;
    }
    const floor = (at.z > 0 ? PLAYER.walkwayHeight : at.x < PLATFORM.left ? -0.42 : 0) + size.y * 0.55;
    if (at.y > floor || speed.y > 0) return;
    at.y = floor;
    // Flesh hardly bounces. It slides a little on its own blood.
    const hard = -speed.y;
    speed.multiplyScalar(0.62).y = hard > 1.6 ? hard * 0.16 : 0;
    lump.spin *= 0.3;
    lump.still = at.y < -0.3 || lump.time > RESTS || (hard < 0.4 && Math.hypot(speed.x, speed.z) < 0.08);
  }

  clear(): void {
    this.all.length = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
}

/** One torn piece, a metre long in every direction: muscle with some fat and skin on it. */
function torn(): THREE.BufferGeometry {
  const shape = new THREE.IcosahedronGeometry(1, 3);
  const places = shape.getAttribute('position');
  const colours = new Float32Array(places.count * 3);
  for (let i = 0; i < places.count; i++) {
    moved.fromBufferAttribute(places, i).normalize();
    const { x, y, z } = moved;
    const bump = 0.34 * Math.sin(x * 4.1 + 1) * Math.sin(y * 5.3 + z * 2) + 0.2 * Math.sin(z * 8.3 + x * 5) * Math.sin(y * 7 + 2) + 0.07 * Math.sin(x * 21 + y * 17 + z * 19);
    moved.multiplyScalar(1 + bump);
    places.setXYZ(i, moved.x, moved.y, moved.z);
    const fat = Math.max(0, Math.sin(x * 6 + z * 7 + 2) * Math.sin(y * 9)) ** 3;
    const deep = 0.5 + 0.5 * Math.sin(y * 13 + x * 9) * Math.sin(z * 11);
    colour.setRGB(0.05 + 0.055 * deep, 0.0035 + 0.005 * deep, 0.003 + 0.003 * deep).lerp(FAT, fat * 0.55);
    colours.set([colour.r, colour.g, colour.b], i * 3);
  }
  shape.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  shape.computeVertexNormals();
  return shape;
}

const FAT = new THREE.Color(0.2, 0.1, 0.045);
const UP = new THREE.Vector3(0, 1, 0);
const colour = new THREE.Color();
const moved = new THREE.Vector3();
const turning = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
