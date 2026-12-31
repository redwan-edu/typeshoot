import * as THREE from 'three';
import type { Rig } from './rig';

const LINK = 0.062;
const LINKS = 150;
/** Metres per second at which the chain comes back in when he lets go of the swing. */
const REEL = 7;

/** The Conductor's signal lamp: drags over the floor on its chain, and flies out on it when he swings. */
export class Lamp {
  /** The part of the chain that is only seen while the lamp is thrown out. In the station's coordinates. */
  readonly chain: THREE.InstancedMesh;
  /** Where the lamp hangs from its chain, in the station's coordinates. */
  readonly at = new THREE.Vector3();
  private readonly before = new THREE.Vector3();
  private readonly hand: number;
  private readonly links: number;
  private readonly lamp: number;
  private readonly length: number;
  private readonly tall: number;
  private fresh = true;
  private scrape = 0;
  /** How far the chain is out. */
  private out = 0;
  private readonly push = new THREE.Vector3();

  constructor(private readonly rig: Rig, private readonly size: number) {
    this.hand = rig.find('hand_r');
    this.links = rig.release('chain');
    this.lamp = rig.release('lamp');
    this.length = rig.lengthTo(this.lamp);
    this.tall = rig.rest[this.lamp]!.y;
    this.chain = new THREE.InstancedMesh(
      new THREE.TorusGeometry(0.026, 0.0075, 5, 10).scale(1.35, 0.8, 1),
      new THREE.MeshStandardMaterial({ color: 0x4a3f38, roughness: 0.55, metalness: 0.8, emissive: 0x2a0d06, emissiveIntensity: 0.35 }), LINKS,
    );
    this.chain.castShadow = false;
    this.chain.frustumCulled = false;
    this.chain.visible = false;
  }

  restart(): void {
    this.fresh = true;
  }

  /** It hits something hard, and flies off with this speed. */
  bounce(speed: THREE.Vector3): void {
    this.push.copy(speed);
  }

  /** `goal` is where the lamp is swung to, and `hold` how firmly: 0 lets it hang and drag. */
  update(toWorld: THREE.Matrix4, dt: number, goal: THREE.Vector3 | null, hold: number): void {
    const { rig, at, before, size } = this;
    const hand = grip.copy(rig.at[this.hand]!).applyMatrix4(toWorld);
    const long = this.length * size;
    const floor = this.tall * size;
    if (this.fresh) {
      at.copy(hand).y -= long;
      before.copy(at);
      this.fresh = false;
      this.out = long;
    }
    if (this.push.lengthSq() > 0) {
      before.copy(at).addScaledVector(this.push, -dt);
      this.push.set(0, 0, 0);
    }
    // It keeps its speed, gravity pulls it down, and the floor slows it.
    const drag = at.y < floor + 0.02 ? Math.exp(-dt * 14) : Math.exp(-dt * 0.8);
    moved.copy(at).sub(before).multiplyScalar(drag);
    before.copy(at);
    at.add(moved);
    at.y -= 9.8 * dt * dt;
    if (goal) at.lerp(goal, hold);
    let out = line.copy(at).sub(hand).length();
    // Thrown out on its chain it doesn't snap back. It is pulled in.
    const loose = goal ? 0 : Math.max(0, this.out - long - dt * REEL);
    const reach = goal ? Math.max(long, out * hold) : long + loose;
    if (out > reach || (!goal && loose === 0)) at.copy(hand).addScaledVector(line, reach / Math.max(out, 1e-6));
    if (at.y < floor) {
      // The chain slants when the hand is lower than the chain is long.
      at.y = floor;
      const drop = Math.min(hand.y - floor, long);
      const flat = Math.sqrt(Math.max(0, long * long - drop * drop));
      line.set(at.x - hand.x, 0, at.z - hand.z);
      if (line.lengthSq() < 1e-6) line.set(0, 0, -1);
      if (!goal && loose === 0) at.set(hand.x, floor, hand.z).addScaledVector(line.normalize(), flat);
    }
    this.scrape = at.y < floor + 0.02 ? moved.length() / Math.max(dt, 1e-3) : 0;

    // Everything back into the zombie's own space.
    toBody.copy(toWorld).invert();
    line.copy(at).sub(hand);
    out = this.out = line.length();
    const end = body.copy(at).applyMatrix4(toBody);
    const along = local.copy(hand).applyMatrix4(toBody).sub(end).normalize();
    const links = rig.turn[this.links]!.setFromUnitVectors(UP, along);
    rig.at[this.links]!.copy(end).addScaledVector(along, this.length);
    rig.at[this.lamp]!.copy(end);
    // The lamp itself hangs, and only leans over when the pull is strong or it is on the floor.
    rig.turn[this.lamp]!.identity().slerp(links, goal ? 0.85 : 0.25);
    this.drawChain(hand, out - long);
  }

  /** Metres per second it scrapes over the floor, for the sound. */
  get scraping(): number {
    return this.scrape;
  }

  private drawChain(hand: THREE.Vector3, long: number): void {
    const { chain, at } = this;
    chain.visible = long > 0.05;
    if (!chain.visible) return;
    const count = Math.min(LINKS, Math.ceil(long / LINK));
    chain.count = count;
    const whole = line.copy(at).sub(hand);
    const far = whole.length();
    pull.setFromUnitVectors(RIGHT, whole.normalize());
    // Taut near the hand, sagging in the middle.
    const sag = Math.min(0.5, long * 0.05);
    for (let i = 0; i < count; i++) {
      const s = ((i + 0.5) * long) / count;
      moved.copy(hand).addScaledVector(whole, s);
      moved.y -= sag * 4 * (s / far) * (1 - s / far);
      turn.copy(pull).multiply(twist.setFromAxisAngle(RIGHT, i % 2 ? 0 : Math.PI / 2));
      chain.setMatrixAt(i, matrix.compose(moved, turn, scale.setScalar(this.size * 1.1)));
    }
    chain.instanceMatrix.needsUpdate = true;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const grip = new THREE.Vector3();
const moved = new THREE.Vector3();
const line = new THREE.Vector3();
const body = new THREE.Vector3();
const local = new THREE.Vector3();
const toBody = new THREE.Matrix4();
const pull = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const twist = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const scale = new THREE.Vector3();
