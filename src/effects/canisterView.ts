import * as THREE from 'three';
import { CANISTER, type PowerKind } from '../config/tuning';
import type { Canister } from '../core/powers';
import { Burst } from '../player/burst';
import { smooth } from '../player/motion';

/** Light of each power-up. Also used on its word and on the display. */
export const POWER_COLOURS: Record<PowerKind, THREE.Color> = {
  freeze: new THREE.Color(0.22, 0.72, 1.35),
  chain: new THREE.Color(0.72, 0.28, 1.5),
  shockwave: new THREE.Color(1.5, 0.62, 0.12),
};
const CEILING = 4.4;
/** Where the cable is tied, above the middle of the canister. */
const HOOK = 0.42;

/** A power-up on a cable: a steel cage around a glass cylinder with something glowing in it. */
export class CanisterView {
  readonly group = new THREE.Group();
  readonly label = document.createElement('div');
  /** Middle of the glass, in the station's coordinates. */
  readonly middle = new THREE.Vector3();
  private readonly swinging = new THREE.Group();
  private readonly cable: THREE.Mesh;
  private readonly liquid: THREE.ShaderMaterial;
  private readonly halo: THREE.ShaderMaterial;
  private readonly shards = new Burst({ count: 90, color: new THREE.Color(1, 1, 1), size: [0.06, 0.012], life: 1.1, gravity: 5, glowing: true, opacity: 1 });
  private readonly cloud = new Burst({ count: 90, color: new THREE.Color(1, 1, 1), size: [0.25, 1.7], life: 1.5, gravity: -0.1, glowing: true, opacity: 0.16 });
  private time = 0;
  /** It jolts when it is hit. */
  private readonly push = { x: 0, z: 0, speedX: 0, speedZ: 0 };

  constructor(scene: THREE.Scene) {
    this.label.className = 'word canister';
    const steel = new THREE.MeshStandardMaterial({ color: 0x6d7273, metalness: 0.9, roughness: 0.46 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1c1d, metalness: 0.5, roughness: 0.62 });
    const colour = { value: POWER_COLOURS.freeze };
    this.liquid = new THREE.ShaderMaterial({
      uniforms: { uColour: colour, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vAt; varying vec3 vOut; varying vec3 vEye; void main() { vAt = uv; vec4 seen = modelViewMatrix * vec4( position, 1.0 ); vOut = normalMatrix * normal; vEye = - seen.xyz; gl_Position = projectionMatrix * seen; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uColour;
        uniform float uTime;
        varying vec2 vAt;
        varying vec3 vOut, vEye;
        void main() {
          // Slow clouds that rise and turn.
          vec2 p = vec2( vAt.x * 12.566, vAt.y * 3.0 - uTime * 0.35 );
          float swirl = sin( p.x + 1.7 * sin( p.y * 2.1 + uTime * 0.6 ) ) * sin( p.y * 3.3 + 1.3 * sin( p.x * 2.0 - uTime * 0.4 ) );
          float depth = max( 0.0, dot( normalize( vOut ), normalize( vEye ) ) );
          float glow = 0.30 + 0.55 * depth + 0.45 * swirl * depth;
          gl_FragColor = vec4( uColour * ( 0.12 + 0.85 * glow * glow ) + vec3( 0.10 ) * pow( depth, 8.0 ), 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.halo = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColour: colour, uShown: { value: 1 } },
      // Always faces the eye.
      vertexShader: 'varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; vec4 seen = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ); seen.xy += position.xy; gl_Position = projectionMatrix * seen; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uColour;
        uniform float uShown;
        varying vec2 vAt;
        void main() {
          float away = length( vAt );
          gl_FragColor = vec4( uColour * uShown * 0.16 * pow( max( 0.0, 1.0 - away ), 2.0 ), 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });

    const part = (geometry: THREE.BufferGeometry, material: THREE.Material, y = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = y;
      mesh.castShadow = material instanceof THREE.MeshStandardMaterial;
      this.swinging.add(mesh);
      return mesh;
    };
    part(new THREE.CylinderGeometry(0.105, 0.105, 0.42, 28, 1), this.liquid);
    for (const side of [1, -1]) {
      part(new THREE.CylinderGeometry(0.135, 0.15, 0.075, 28), steel, side * 0.245).rotation.x = side > 0 ? 0 : Math.PI;
      part(new THREE.CylinderGeometry(0.09, 0.12, 0.05, 28), dark, side * 0.305).rotation.x = side > 0 ? 0 : Math.PI;
      part(new THREE.TorusGeometry(0.137, 0.012, 8, 32).rotateX(Math.PI / 2), dark, side * 0.205);
    }
    for (let i = 0; i < 4; i++) {
      const bar = part(new THREE.CylinderGeometry(0.011, 0.011, 0.42, 8), steel);
      bar.position.set(Math.cos((i + 0.5) * (Math.PI / 2)) * 0.132, 0, Math.sin((i + 0.5) * (Math.PI / 2)) * 0.132);
    }
    part(new THREE.TorusGeometry(0.035, 0.009, 8, 20), steel, 0.36);
    part(new THREE.PlaneGeometry(2.4, 2.4), this.halo).renderOrder = 2;
    this.cable = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 6).translate(0, 0.5, 0), dark);
    this.cable.position.y = HOOK - 0.03;
    this.swinging.add(this.cable);
    // Swings around the point where the cable goes into the ceiling.
    this.group.add(this.swinging);
    this.group.visible = false;
    scene.add(this.group, this.shards.points, this.cloud.points);
  }

  /** Lit by a shot from `from`. */
  jolt(from: THREE.Vector3): void {
    const away = Math.atan2(this.middle.x - from.x, from.z - this.middle.z);
    this.push.speedX += 1.1 * Math.sin(away);
    this.push.speedZ += 1.1 * Math.cos(away);
  }

  /** The glass gives way. */
  burst(kind: PowerKind): void {
    const colour = POWER_COLOURS[kind];
    (this.shards.points.material.uniforms.uColor!.value as THREE.Color).copy(colour).multiplyScalar(5);
    (this.cloud.points.material.uniforms.uColor!.value as THREE.Color).copy(colour).multiplyScalar(0.8);
    this.shards.emit(this.middle, up.set(0, 0.6, 0.4), 80, 3.4);
    this.cloud.emit(this.middle, up.set(0, 0, 0.3), 70, 1.5);
  }

  update(canister: Canister | null, dt: number, scale: number): void {
    this.time += dt;
    this.shards.update(dt, scale);
    this.cloud.update(dt, scale);
    this.group.visible = canister !== null;
    if (!canister) return;
    const { push } = this;
    for (const [at, speed] of [['x', 'speedX'], ['z', 'speedZ']] as const) {
      push[speed] += (-14 * push[at] - 1.5 * push[speed]) * dt;
      push[at] += push[speed] * dt;
    }
    const { kind, x, distance, time, leaving } = canister;
    this.liquid.uniforms.uColour!.value = POWER_COLOURS[kind];
    this.halo.uniforms.uColour!.value = POWER_COLOURS[kind];
    this.liquid.uniforms.uTime!.value = this.time;
    this.halo.uniforms.uShown!.value = 0.85 + 0.15 * Math.sin(this.time * 3.1);
    const down = smooth(0, CANISTER.lower * 0.9, time) * smooth(CANISTER.lower, 0, leaving);
    // The cable gives a little when it stops.
    const bounce = time > CANISTER.lower * 0.9 ? 0.07 * Math.exp(-(time - CANISTER.lower * 0.9) * 3) * Math.sin((time - CANISTER.lower * 0.9) * 13) : 0;
    const y = THREE.MathUtils.lerp(CEILING + 0.5, CANISTER.height, down) - bounce;
    const long = Math.max(0.05, CEILING - y - HOOK + 0.03);
    this.group.position.set(x, y + HOOK + long, -distance);
    this.group.rotation.set(push.z * 0.4 + 0.02 * Math.sin(this.time * 1.7), 0, -push.x * 0.4 + 0.035 * Math.sin(this.time * 1.31 + 1));
    this.swinging.position.y = -(HOOK + long);
    this.swinging.rotation.y = this.time * 0.5;
    this.cable.scale.y = long + 0.03;
    this.group.updateMatrixWorld(true);
    this.swinging.getWorldPosition(this.middle);
  }

  clear(): void {
    this.group.visible = false;
    this.shards.clear();
    this.cloud.clear();
    Object.assign(this.push, { x: 0, z: 0, speedX: 0, speedZ: 0 });
  }
}

const up = new THREE.Vector3();
