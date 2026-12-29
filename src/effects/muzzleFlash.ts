import * as THREE from 'three';
import type { WeaponSpec } from '../config/weapons';
import { shared } from '../world/shared';

type Three = readonly [number, number, number];

/** How the gas at the muzzle burns: colours from the middle outwards, how far it is thrown in metres, and for how long. */
interface Fire {
  readonly hot: Three;
  readonly warm: Three;
  readonly cool: Three;
  /** Width of the ball in front of the muzzle, and length of the tongue ahead of it. */
  readonly ball: number;
  readonly tongue: number;
  /** Length of the jets that the slots at the end of the barrel throw aside. */
  readonly jets: number;
  /** 0 a smooth glow, 1 torn to shreds. */
  readonly ragged: number;
  readonly seconds: number;
}

const FIRES: Readonly<Record<WeaponSpec['shot']['kind'], Fire>> = {
  // Much powder behind a heavy load: fire to both sides, with a trace of violet from the coils.
  slug: { hot: [9.5, 6.4, 4], warm: [2.7, 0.8, 0.2], cool: [0.34, 0.045, 0.02], ball: 0.155, tongue: 0.34, jets: 0.22, ragged: 0.9, seconds: 0.075 },
  // Air that is torn apart by the beam: no powder, so it is gone sooner and stays close to the lens.
  bolts: { hot: [10, 4.6, 3.2], warm: [2.6, 0.12, 0.045], cool: [0.36, 0.008, 0.005], ball: 0.1, tongue: 0.17, jets: 0, ragged: 0.55, seconds: 0.045 },
  bullet: { hot: [9.5, 6.5, 2.7], warm: [2.7, 0.86, 0.12], cool: [0.36, 0.055, 0.007], ball: 0.125, tongue: 0.24, jets: 0.11, ragged: 1, seconds: 0.055 },
};

/** Ball, tongue, two jets aside and one up. */
const PARTS = 5;

/** Burning gas at the muzzle. Only the newest shot has one: the last is gone long before the next letter. */
export class MuzzleFlash {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private fire = FIRES.bullet;
  private power = 1;
  private age = Infinity;

  constructor(private readonly random: () => number = Math.random) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('part', new THREE.InstancedBufferAttribute(Float32Array.from({ length: PARTS }, (_, i) => i), 1));
    geometry.instanceCount = PARTS;
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        uniforms: {
          uNoise: shared.uNoise,
          uAt: { value: new THREE.Vector3() }, uWay: { value: new THREE.Vector3(0, 0, -1) },
          uSize: { value: new THREE.Vector3() }, uRagged: { value: 1 }, uAge: { value: 0 }, uSeed: { value: new THREE.Vector4() },
          uHot: { value: new THREE.Color() }, uWarm: { value: new THREE.Color() }, uCool: { value: new THREE.Color() }, uBright: { value: 1 },
        },
        vertexShader: /* glsl */ `
          attribute float part;
          uniform vec3 uAt, uWay, uSize;
          uniform vec4 uSeed;
          uniform float uAge;
          varying vec2 vAt;
          varying float vPart;
          void main() {
            vPart = part;
            vAt = position.xy;
            vec3 at = ( modelViewMatrix * vec4( uAt, 1.0 ) ).xyz;
            vec3 way = normalize( ( modelViewMatrix * vec4( uWay, 0.0 ) ).xyz );
            // The gas is thrown out at once and then slows down.
            float grown = 0.55 + 0.45 * sqrt( uAge );
            vec3 seen;
            if ( part < 0.5 ) {
              float a = uSeed.x * 6.283;
              vec2 turned = mat2( cos( a ), sin( a ), - sin( a ), cos( a ) ) * position.xy;
              seen = at + way * uSize.x * 0.32 * grown + vec3( turned * uSize.x * grown, 0.0 );
            } else {
              vec3 aside = normalize( cross( way, vec3( 0.0, 1.0, 0.0 ) ) );
              vec3 along = way;
              float far = uSize.y;
              float wide = uSize.y * 0.24;
              if ( part > 1.5 ) {
                along = part < 2.5 ? aside : part < 3.5 ? - aside : cross( aside, way );
                along = normalize( along + way * ( 0.35 + 0.3 * uSeed.y ) );
                far = uSize.z * ( part < 2.5 ? 0.75 + 0.5 * uSeed.y : part < 3.5 ? 0.75 + 0.5 * uSeed.z : 0.45 + 0.4 * uSeed.w );
                wide = far * 0.3;
              }
              vec3 end = at + along * far * grown;
              // Turned towards your eye around its own length.
              vec3 across = cross( along, normalize( - ( at + end ) ) );
              across = dot( across, across ) < 1e-6 ? vec3( 1.0, 0.0, 0.0 ) : normalize( across );
              seen = mix( at, end, position.x * 0.5 + 0.5 ) + across * position.y * wide;
            }
            gl_Position = projectionMatrix * vec4( seen, 1.0 );
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uNoise;
          uniform vec4 uSeed;
          uniform float uRagged, uAge, uBright;
          uniform vec3 uHot, uWarm, uCool;
          varying vec2 vAt;
          varying float vPart;
          void main() {
            float heat;
            float glow = 0.0;
            if ( vPart < 0.5 ) {
              // Gas that rolls outwards: the picture is pulled about by slow swirls, so nothing in it runs straight.
              vec2 swirl = vec2( texture2D( uNoise, vAt * 0.15 + uSeed.xy, 3.0 ).r, texture2D( uNoise, vAt * 0.15 + uSeed.zw, 3.0 ).g ) - 0.5;
              vec2 at = vAt + swirl * ( 0.55 + 0.35 * uAge ) * uRagged;
              float away = length( at );
              vec2 ray = at / max( away, 1e-3 );
              float shreds = texture2D( uNoise, ray * 0.09 + at * 0.05 + uSeed.xy, 3.0 ).r * 0.7 + texture2D( uNoise, ray * 0.18 + at * 0.12 + uSeed.zw, 2.5 ).g * 0.3;
              float curls = texture2D( uNoise, at * 0.26 - ray * uAge * 0.10 + uSeed.yz, 2.5 ).b * 0.68 + texture2D( uNoise, at * 0.7 - ray * uAge * 0.16 + uSeed.wx, 2.0 ).r * 0.32;
              float edge = mix( 0.74, 0.30 + 0.85 * smoothstep( 0.3, 0.72, shreds ), uRagged );
              heat = pow( max( 0.0, 1.0 - away / edge ), 0.85 );
              heat *= 1.0 + ( curls - 0.5 ) * 2.6 * uRagged * smoothstep( 0.02, 0.3, away );
              heat *= smoothstep( 1.0, 0.72, length( vAt ) );
              glow = exp( - dot( vAt, vAt ) * 5.0 ) - 0.0067;
            } else {
              float along = vAt.x * 0.5 + 0.5;
              float curls = texture2D( uNoise, vec2( along * 0.3 - uAge * 0.12, vAt.y * 0.1 ) + uSeed.xw + vPart * 0.31, 3.0 ).r;
              float fine = texture2D( uNoise, vec2( along * 0.6 - uAge * 0.25, vAt.y * 0.22 ) + uSeed.zy + vPart * 0.17, 2.5 ).g;
              // Narrow at the muzzle, then a flame that breaks up.
              float body = 0.14 + 0.85 * pow( along, 0.6 ) * ( 1.0 - 0.7 * along );
              float away = abs( vAt.y + ( curls - 0.5 ) * 0.9 * along * uRagged ) / body;
              heat = ( 1.0 - away ) * ( 1.0 - along * ( 0.72 + 0.5 * uRagged * fine ) ) + ( fine - 0.5 ) * 0.5 * uRagged * along;
              heat *= smoothstep( 1.0, 0.82, along ) * smoothstep( 1.0, 0.8, abs( vAt.y ) );
            }
            // It cools from the edge inwards.
            heat = clamp( heat * ( 1.25 - 0.4 * uAge ) - 0.55 * uAge * uAge, 0.0, 1.0 );
            vec3 fire = uCool * smoothstep( 0.0, 0.25, heat );
            fire = mix( fire, uWarm, smoothstep( 0.12, 0.55, heat ) );
            fire = mix( fire, uHot, smoothstep( 0.52, 1.0, heat ) );
            // The air around it lights up as well.
            gl_FragColor = vec4( ( fire * smoothstep( 0.0, 0.16, heat ) + uWarm * 0.028 * max( glow, 0.0 ) ) * uBright, 1.0 );
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
  }

  /** `power` is 1 for a letter. */
  light(kind: WeaponSpec['shot']['kind'], power: number): void {
    const { uniforms } = this.mesh.material;
    this.fire = FIRES[kind];
    // No two shots burn the same.
    this.power = power * (0.8 + 0.4 * this.random());
    this.age = 0;
    uniforms.uSeed!.value.set(this.random(), this.random(), this.random(), this.random());
    uniforms.uRagged!.value = this.fire.ragged;
    for (const [name, colour] of [['uHot', this.fire.hot], ['uWarm', this.fire.warm], ['uCool', this.fire.cool]] as const) uniforms[name]!.value.setRGB(...colour);
  }

  /** It stays at the muzzle, which has moved a little since. `strength` softens it. */
  update(muzzle: THREE.Vector3, way: THREE.Vector3, dt: number, strength: number): void {
    const { mesh, fire, power } = this;
    const age = this.age / fire.seconds;
    // Drawn before it ages, so that even on a slow screen it is there for one picture.
    mesh.visible = age < 1;
    this.age += dt;
    if (!mesh.visible) return;
    const { uniforms } = mesh.material;
    uniforms.uAt!.value.copy(muzzle);
    uniforms.uWay!.value.copy(way);
    uniforms.uAge!.value = age;
    uniforms.uSize!.value.set(fire.ball, fire.tongue, fire.jets).multiplyScalar(power);
    uniforms.uBright!.value = strength * (1 - age * age);
  }

  clear(): void {
    this.age = Infinity;
    this.mesh.visible = false;
  }
}
