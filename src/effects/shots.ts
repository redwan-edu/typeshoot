import * as THREE from 'three';
import type { WeaponSpec } from '../config/weapons';
import { Burst } from '../player/burst';
import { MuzzleFlash } from './muzzleFlash';
import { Ribbons } from './ribbons';
import { Specks } from './specks';

/** Where the light of the newest shot falls, and how strong it is. Read by every lit material. */
export const shotLight = {
  uShotFrom: { value: new THREE.Vector3() },
  uShotTo: { value: new THREE.Vector3() },
};

/**
 * Makes the first point light shine from the nearest spot on the way of the shot instead of from one point,
 * so a laser bolt lights the walls, water and bodies it flies past.
 */
export const shineAlongShot = (chunk: string): string =>
  chunk.replace(/(pointLight = pointLights\[ i \];)/, `$1
    #if UNROLLED_LOOP_INDEX == 0
      vec3 shotStart = ( viewMatrix * vec4( uShotFrom, 1.0 ) ).xyz;
      vec3 shotAlong = ( viewMatrix * vec4( uShotTo, 1.0 ) ).xyz - shotStart;
      pointLight.position = shotStart + shotAlong * clamp( dot( geometryPosition - shotStart, shotAlong ) / max( dot( shotAlong, shotAlong ), 1e-4 ), 0.0, 1.0 );
    #endif`);

export const SHOT_PARS = 'uniform vec3 uShotFrom;\nuniform vec3 uShotTo;\n';

type Look = WeaponSpec['shot'];

/** One thing in the air: a slug, a bolt or a bullet. */
interface Flight {
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  /** Metres to go, and metres per second. */
  readonly far: number;
  readonly speed: number;
  /** Seconds since it left the muzzle. Negative while it waits for its turn. */
  time: number;
  /** It has not left the muzzle yet. */
  fresh: boolean;
  /** Seconds since it arrived. */
  landed: number;
  readonly strong: boolean;
  readonly look: Look;
  readonly land: () => void;
}

/** Nothing is longer in the air than this, however far away the zombie is. The last letter gets there almost at once. */
const LONGEST = 0.1;
const FINAL = 0.05;
/** Seconds the flare where it lands can be seen. */
const FLARE = 0.07;

/** How long a shot is in the air, in seconds. */
export const flightTime = (far: number, { speed }: Look, strong: boolean): number => Math.min(strong ? FINAL : LONGEST, far / speed);

/** What the guns fire. Every letter sends its own shots: each flies, lands and is gone. */
export class Shots {
  readonly flash: MuzzleFlash;
  readonly light = new THREE.PointLight(new THREE.Color(0.3, 0.92, 1), 0, 9);
  private readonly ribbons = new Ribbons(90, { glowing: true, halo: 1 });
  /** What a heavy slug leaves in the air. */
  private readonly vapour = new Burst({ count: 150, color: new THREE.Color(0.16, 0.13, 0.26), size: [0.03, 0.26], life: 0.8, gravity: -0.1, glowing: false, opacity: 0.17, ragged: true });
  /** Powder that still burns as it leaves the barrel, and the smoke that is left. */
  private readonly powder: Specks;
  private readonly smoke = new Burst({ count: 90, color: new THREE.Color(0.2, 0.2, 0.195), size: [0.05, 0.42], life: 1.15, gravity: -0.12, glowing: false, opacity: 0.2, ragged: true });
  private flights: Flight[] = [];
  /** Where the newest shot goes. */
  private readonly ahead = new THREE.Vector3(0, 0, -1);
  private glow = 0;
  /** How far the light of the newest shot reaches along its way, 0 to 1. */
  private lights = 1;

  constructor(scene: THREE.Scene, private readonly random: () => number = Math.random) {
    this.flash = new MuzzleFlash(random);
    this.powder = new Specks({ count: 90, glowing: true, colours: [new THREE.Color(16, 9, 3.5), new THREE.Color(5, 1, 0.12)], width: 0.0021, trail: 0.011, life: 0.2, gravity: 4, drag: 7, bounce: 0 }, random);
    scene.add(this.light, this.ribbons.mesh, this.vapour.points, this.smoke.points, this.powder.ribbons.mesh, this.flash.mesh);
  }

  /** Number of shots in the air. */
  get count(): number {
    return this.flights.length;
  }

  /** `land` is called when a piece of the shot arrives, with its number, counted from 0. */
  fire(from: THREE.Vector3, to: THREE.Vector3, strong: boolean, look: Look, land: (piece: number, at: THREE.Vector3) => void): void {
    const far = Math.max(0.05, from.distanceTo(to));
    const speed = far / flightTime(far, look, strong);
    for (let i = 0; i < look.burst; i++) {
      const at = to.clone();
      const any = () => (this.random() - 0.5) * 2 * look.spread;
      if (i > 0) at.add(way.set(any(), any(), 0));
      this.flights.push({ from: from.clone(), to: at, far, speed, time: -i * look.every, fresh: true, landed: -1, strong, look, land: () => land(i, at) });
    }
    if (this.flights.length > 36) this.flights.splice(0, this.flights.length - 36);
    if (look.kind === 'slug') {
      // Rings of vapour hang along its way for a moment.
      way.subVectors(to, from);
      const puffs = Math.min(18, Math.ceil(far * 1.6));
      for (let i = 1; i <= puffs; i++) this.vapour.emit(point.copy(from).addScaledVector(way, (i - this.random() * 0.6) / puffs), STILL, strong ? 2 : 1, 0.09);
    }
    // Fast typing keeps the light on instead of making it flash.
    this.glow = Math.max(this.glow, strong ? 1.5 : 1);
    shotLight.uShotTo.value.copy(to);
    // Gunpowder only lights up what is close to the muzzle.
    this.lights = look.kind === 'bullet' ? Math.min(1, 1.6 / far) : 1;
    const [r, g, b] = look.colour;
    // Never quite pure: a room lit in one colour looks like a disco.
    this.light.color.setRGB(r, g, b).multiplyScalar(1 / Math.max(r, g, b)).lerp(WHITE, 0.12);
  }

  /** `muzzle` is where the gun ends now. `strength` softens the light. A very soft one also fades slowly, so it never flashes. */
  update(muzzle: THREE.Vector3, dt: number, strength: number, pixelsPerMetre: number): void {
    const { ribbons, light } = this;
    ribbons.begin();
    for (const flight of this.flights) {
      const { from, to, far, speed, look, strong } = flight;
      const waited = flight.time < 0 || flight.fresh;
      flight.time += dt;
      const { time } = flight;
      if (time < 0) continue;
      if (waited) this.ignite(muzzle, flight);
      flight.fresh = false;
      const [r, g, b] = look.colour;
      const width = look.width * (strong ? 1.5 : 1);
      way.subVectors(to, from).divideScalar(far);
      const head = time * speed;
      if (head >= far && flight.landed < 0) {
        flight.landed = 0;
        flight.land();
      } else if (flight.landed >= 0) flight.landed += dt;
      const tail = head - look.length * (strong ? 1.4 : 1);
      if (tail < far) ribbons.add(point.copy(from).addScaledVector(way, Math.max(0, tail)), end.copy(from).addScaledVector(way, Math.min(far, head)), r, g, b, width);
      if (flight.landed >= 0 && flight.landed < FLARE && look.kind !== 'bullet') {
        const bright = 1 - flight.landed / FLARE;
        ribbons.add(point.copy(to).addScaledVector(way, -0.03), to, (3 + r * 0.4) * bright, (3 + g * 0.4) * bright, (3 + b * 0.4) * bright, look.kind === 'slug' ? 0.24 : strong ? 0.18 : 0.1);
      }
    }
    ribbons.end();
    this.flights = this.flights.filter(({ time, far, speed, landed, look }) => landed < FLARE || time * speed < far + look.length * 1.4);
    this.vapour.update(dt, pixelsPerMetre);
    this.smoke.update(dt, pixelsPerMetre);
    this.powder.update(dt);
    this.flash.update(muzzle, this.ahead, dt, strength);

    light.intensity = this.glow * 7 * strength;
    this.glow *= Math.exp(-dt * (strength < 0.3 ? 4 : 11));
    if (this.glow < 0.01) this.glow = 0;
    shotLight.uShotFrom.value.copy(muzzle);
    // Ends just short of the skin, or the spot it hits would burn out completely white.
    const { value: to } = shotLight.uShotTo;
    light.position.copy(to).sub(muzzle).multiplyScalar(this.lights);
    if (this.lights < 1) to.copy(muzzle).add(light.position);
    this.lights = 1;
    const long = light.position.length();
    light.position.multiplyScalar(Math.min(1, 0.9 / Math.max(long, 0.01))).add(muzzle);
  }

  /** Fire, burning powder and smoke at the muzzle, the moment something leaves it. */
  private ignite(muzzle: THREE.Vector3, { look: { kind }, strong, from, to }: Flight): void {
    this.flash.light(kind, strong ? 1.4 : 1);
    this.ahead.subVectors(to, from).normalize();
    if (kind === 'bolts') return;
    const heavy = kind === 'slug';
    this.powder.emit(muzzle, drift.copy(this.ahead).multiplyScalar(heavy ? 9 : 7), Math.round((heavy ? 13 : 8) * (strong ? 1.8 : 1)), 4.2);
    this.smoke.emit(muzzle, drift.copy(this.ahead).multiplyScalar(0.75).addScaledVector(UP, 0.1), strong ? 8 : heavy ? 4 : 3, 0.2);
  }

  clear(): void {
    this.flights = [];
    this.glow = this.light.intensity = 0;
    this.vapour.clear();
    this.smoke.clear();
    this.powder.clear();
    this.flash.clear();
    this.ribbons.begin();
    this.ribbons.end();
  }
}

const WHITE = new THREE.Color(1, 1, 1);
const STILL = new THREE.Vector3(0, 0.02, 0);
const UP = new THREE.Vector3(0, 1, 0);
const way = new THREE.Vector3();
const drift = new THREE.Vector3();
const point = new THREE.Vector3();
const end = new THREE.Vector3();
