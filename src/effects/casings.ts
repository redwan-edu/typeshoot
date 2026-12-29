import * as THREE from 'three';
import { PLAYER } from '../config/tuning';

const MOST = 12;
/** Seconds one is seen. */
const LASTS = 1.5;

interface Casing {
  time: number;
  readonly at: THREE.Vector3;
  readonly speed: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  readonly axis: THREE.Vector3;
  spin: number;
}

/** Empty brass cartridges that jump out of the pistol and bounce over the walkway. */
export class Casings {
  readonly mesh: THREE.InstancedMesh;
  private readonly all: Casing[] = [];

  constructor(scene: THREE.Scene, private readonly random: () => number = Math.random) {
    const shape = new THREE.CylinderGeometry(0.0047, 0.0051, 0.019, 9);
    this.mesh = new THREE.InstancedMesh(shape, new THREE.MeshStandardMaterial({ color: 0xc8913c, metalness: 0.55, roughness: 0.32 }), MOST);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** One leaves the gun. `eyes` is the way you look: it flies to your right. */
  eject(from: THREE.Vector3, eyes: THREE.Quaternion): void {
    if (this.all.length >= MOST) this.all.shift();
    const any = () => this.random() - 0.5;
    this.all.push({
      time: 0, at: from.clone(), speed: new THREE.Vector3(1.5 + any() * 0.7, 1.45 + any() * 0.6, 0.25 + any() * 0.4).applyQuaternion(eyes),
      turn: new THREE.Quaternion().setFromAxisAngle(UP, any() * 6), axis: new THREE.Vector3(any(), any() + 0.2, any()).normalize(), spin: 22 + any() * 14,
    });
  }

  update(dt: number): void {
    const { all, mesh } = this;
    for (const casing of all) {
      const { at, speed } = casing;
      casing.time += dt;
      speed.y -= 9.8 * dt;
      at.addScaledVector(speed, dt);
      casing.turn.premultiply(turning.setFromAxisAngle(casing.axis, casing.spin * dt));
      if (at.y > FLOOR || speed.y > 0) continue;
      at.y = FLOOR;
      speed.multiplyScalar(0.55).y *= -0.65;
      casing.spin *= 0.5;
    }
    while (all[0] && all[0].time > LASTS) all.shift();
    all.forEach(({ at, turn, time }, i) => mesh.setMatrixAt(i, matrix.compose(at, turn, size.setScalar(Math.min(1, (LASTS - time) * 6)))));
    mesh.count = all.length;
    mesh.visible = all.length > 0;
    if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.all.length = 0;
    this.update(0);
  }
}

const FLOOR = PLAYER.walkwayHeight + 0.005;
const UP = new THREE.Vector3(0, 1, 0);
const turning = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const size = new THREE.Vector3();
