import * as THREE from 'three';
import { ATTACKS, PLAYER, type AttackKind } from '../config/tuning';
import type { Attack } from '../core/simulation';
import { Burst } from '../player/burst';

const COLOURS: Record<AttackKind, THREE.Color> = {
  spit: new THREE.Color(0.55, 1.5, 0.12),
  lunge: new THREE.Color(1.9, 0.22, 0.1),
  swing: new THREE.Color(1.9, 0.75, 0.15),
};
const BOTTOM = 0.85;
const TOP = 3.1;
/** Where acid lands: just behind the barricade, at chest height. */
const LANDING_HEIGHT = 1.72;

/** The visor's danger mark on the walkway, and the acid on its way to you. */
export class AttackView {
  readonly marker: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly acid: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private readonly drops = new Burst({ count: 160, color: new THREE.Color(0.42, 0.85, 0.08), size: [0.05, 0.012], life: 0.6, gravity: 7, glowing: false, opacity: 0.9 });
  private readonly fumes = new Burst({ count: 60, color: new THREE.Color(0.28, 0.42, 0.12), size: [0.12, 0.7], life: 1.4, gravity: -0.25, glowing: false, opacity: 0.16 });
  private readonly splinters = new Burst({ count: 90, color: new THREE.Color(0.16, 0.12, 0.09), size: [0.035, 0.02], life: 0.8, gravity: 8, glowing: false, opacity: 1 });
  private readonly sparks = new Burst({ count: 90, color: new THREE.Color(6, 2.4, 0.6), size: [0.024, 0.006], life: 0.5, gravity: 6, glowing: true, opacity: 1 });
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private shown = 0;
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.marker = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: { uColour: { value: COLOURS.spit }, uShown: { value: 0 }, uCharge: { value: 0 }, uTime: { value: 0 }, uWidth: { value: 1 }, uEscape: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vAt;
          void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColour;
          uniform float uShown, uCharge, uTime, uWidth, uEscape;
          varying vec2 vAt;
          void main() {
            vec2 at = vec2( vAt.x * uWidth, vAt.y * ${(TOP - BOTTOM).toFixed(2)} );
            float edge = min( at.x, uWidth - at.x );
            // A sharp line on both sides, a soft glow inside them, and nothing in the middle to hide the zombies.
            float line = smoothstep( 0.022, 0.006, edge ) + 0.22 * exp( - edge * 16.0 );
            float beat = 0.72 + 0.28 * sin( uTime * ( 9.0 + 16.0 * uCharge ) );
            float scan = 0.85 + 0.15 * sin( at.y * 70.0 - uTime * 9.0 );
            // Arrows that run towards the safe side.
            vec2 row = vec2( at.x * uEscape - uTime * 0.55, at.y - 0.42 );
            float spot = fract( row.x / 0.17 ) * 0.17 - 0.085 + abs( row.y ) * 0.9;
            float arrow = smoothstep( 0.020, 0.010, abs( spot ) ) * smoothstep( 0.075, 0.065, abs( row.y ) ) * abs( uEscape );
            float fade = smoothstep( 0.0, 0.25, vAt.y ) * smoothstep( 1.0, 0.45, vAt.y );
            float glow = ( line * beat * scan + 0.008 * ( 0.3 + uCharge ) ) * fade + arrow * ( 0.16 + 0.2 * uCharge );
            gl_FragColor = vec4( uColour * glow * uShown, 1.0 );
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.marker.position.set(0, BOTTOM, 0.12);
    this.marker.visible = false;
    this.acid = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({ color: 0x9fd43a, emissive: 0x4f8f0a, emissiveIntensity: 1.6, roughness: 0.12 }));
    this.acid.visible = false;
    scene.add(this.marker, this.acid, ...this.bursts.map((b) => b.points));
  }

  private get bursts(): Burst[] {
    return [this.drops, this.fumes, this.splinters, this.sparks];
  }

  update(attack: Attack | null, playerX: number, mouth: THREE.Vector3 | null, dt: number, pixelsPerMetre: number): void {
    this.time += dt;
    this.shown += THREE.MathUtils.clamp((attack ? 1 : 0) - this.shown, -dt * 8, dt * 9);
    const { marker } = this;
    marker.visible = this.shown > 0.01;
    const values = marker.material.uniforms;
    values.uShown!.value = this.shown;
    values.uTime!.value = this.time;
    this.acid.visible = false;
    if (attack) {
      const { warning, travel } = ATTACKS[attack.kind];
      const low = Math.max(attack.low, -PLAYER.halfWidth - 0.6);
      const high = Math.min(attack.high, PLAYER.halfWidth + 0.6);
      marker.position.x = (low + high) / 2;
      marker.scale.set(high - low, TOP - BOTTOM, 1);
      values.uWidth!.value = high - low;
      values.uColour!.value = COLOURS[attack.kind];
      values.uCharge!.value = 1 - attack.timeLeft / (warning + travel);
      values.uEscape!.value = escape(attack, playerX);
      if (attack.kind === 'spit' && attack.timeLeft < travel && mouth) this.fly(attack, mouth, 1 - attack.timeLeft / travel);
      else if (attack.kind === 'spit' && mouth) this.from.copy(mouth);
    }
    for (const burst of this.bursts) burst.update(dt, pixelsPerMetre);
  }

  private fly(attack: Attack, mouth: THREE.Vector3, t: number): void {
    const { acid, from, to } = this;
    if (t < 0.1) from.copy(mouth);
    to.set(attack.x, LANDING_HEIGHT, 0.75);
    acid.visible = true;
    acid.position.lerpVectors(from, to, t);
    acid.position.y += Math.sin(Math.PI * t) * 0.55;
    // A wobbling lump, stretched along its way.
    const wobble = Math.sin(this.time * 45) * 0.18;
    acid.scale.set(1 + wobble, 1 - wobble, 1.5).multiplyScalar(0.7 + 0.5 * t);
    speed.copy(to).sub(from).multiplyScalar(0.5);
    this.drops.emit(acid.position, speed, 3, 0.7);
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
    this.shown = 0;
    for (const burst of this.bursts) burst.clear();
  }
}

/** Which way to slide: the nearest side with room to stand. 0 when you are already out of it. */
export function escape(attack: Pick<Attack, 'low' | 'high'>, x: number): -1 | 0 | 1 {
  if (x <= attack.low || x >= attack.high) return 0;
  const left = attack.low >= -PLAYER.halfWidth ? x - attack.low : Infinity;
  const right = attack.high <= PLAYER.halfWidth ? attack.high - x : Infinity;
  return left < right ? -1 : 1;
}

const spot = new THREE.Vector3();
const speed = new THREE.Vector3();
