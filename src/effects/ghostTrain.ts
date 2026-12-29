import * as THREE from 'three';
import { shared } from '../world/shared';

/** Metres per second. It never slows down, not even when time does. */
const SPEED = 25;
/** Three carriages. */
const LONG = 42;
const WIDE = 3;
const HIGH = 3.9;
/** The middle of the track, and the height of the train's underside. */
const TRACK = { x: -6.5, low: -0.75 } as const;
/** Metres past the player at which it is gone. */
const GONE = 9;

/** The train that comes for The Conductor: light in the shape of a train, with everyone still on board. It runs through whatever is in its way. */
export class GhostTrain {
  readonly group = new THREE.Group();
  private readonly look: Record<'uNoise' | 'uAge' | 'uFade' | 'uSeed', THREE.IUniform>;
  private front = 0;
  private running = false;

  constructor(private readonly random: () => number = Math.random) {
    this.look = { uNoise: shared.uNoise, uAge: { value: 0 }, uFade: { value: 1 }, uSeed: { value: 0 } };
    const material = (fragment: string, vertex = '') => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.look,
      vertexShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uAge;
        varying vec3 vAt, vFace;
        varying float vAcross;
        void main() {
          vAt = position;
          vFace = normal;
          vec3 at = position;
          ${vertex}
          vec4 seen = modelViewMatrix * vec4( at, 1.0 );
          // 0 where you look straight at it, 1 where you look along it.
          vAcross = 1.0 - abs( dot( normalize( ( modelViewMatrix * vec4( normal, 0.0 ) ).xyz ), normalize( seen.xyz ) ) );
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uAge, uFade, uSeed;
        varying vec3 vAt, vFace;
        varying float vAcross;
        float box( vec2 p, vec2 size, float round, float soft ) {
          vec2 q = abs( p ) - size + round;
          return smoothstep( soft, - soft, length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - round );
        }
        void main() {
          vec3 light = vec3( 0.0 );
          ${fragment}
          gl_FragColor = vec4( light * uFade, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });

    // The nose is at z = 0 and the train lies behind it. The body flutters more and more towards its end.
    const body = new THREE.BoxGeometry(WIDE, HIGH, LONG, 1, 10, 84).translate(0, TRACK.low + HIGH / 2, -LONG / 2);
    const shell = new THREE.Mesh(body, material(/* glsl */ `
      const vec3 COLD = vec3( 0.16, 0.42, 0.46 );
      const vec3 WARM = vec3( 1.0, 0.74, 0.40 );
      float back = - vAt.z;
      float smoke = texture2D( uNoise, vec2( back * 0.035 - uAge * 0.9, vAt.y * 0.16 + uSeed ) ).r * 0.6 + texture2D( uNoise, vec2( back * 0.11 - uAge * 1.6, vAt.y * 0.4 + uSeed ) ).g * 0.4;
      // Streaks that are torn off by its speed.
      float streaks = texture2D( uNoise, vec2( back * 0.012 - uAge * 0.5, vAt.y * 0.9 + uSeed ) ).b;
      float rim = pow( vAcross, 2.5 );
      float whole = smoothstep( ${LONG.toFixed(1)}, ${(LONG * 0.55).toFixed(1)}, back + ( smoke - 0.5 ) * 26.0 );
      if ( abs( vFace.x ) > 0.5 ) {
        float carriage = mod( back, 14.0 );
        float gap = smoothstep( 0.28, 0.12, min( carriage, 14.0 - carriage ) ) * step( 1.0, back );
        // Six windows and two doors to a carriage.
        float bay = carriage / 1.75;
        float n = floor( bay ) + floor( back / 14.0 ) * 8.0;
        vec2 at = vec2( ( fract( bay ) - 0.5 ) * 1.75, vAt.y - 1.62 );
        float door = step( abs( mod( n, 8.0 ) - 3.5 ), 2.0 ) * step( 1.0, abs( mod( n, 8.0 ) - 3.5 ) );
        float pane = mix( box( at, vec2( 0.68, 0.46 ), 0.12, 0.025 ), box( at + vec2( 0.0, 0.06 ), vec2( 0.42, 0.55 ), 0.08, 0.025 ), door );
        float frame = mix( box( at, vec2( 0.74, 0.52 ), 0.15, 0.02 ), box( at + vec2( 0.0, 0.66 ), vec2( 0.62, 1.28 ), 0.05, 0.02 ), door );
        // Someone stands at nearly every one of them, and looks out.
        float dice = fract( sin( n * 12.9898 + uSeed * 7.0 ) * 43758.5453 );
        vec2 who = at - vec2( ( dice - 0.5 ) * 0.55, -0.06 - 0.12 * fract( dice * 7.3 ) );
        float person = max( smoothstep( 0.135, 0.105, length( who * vec2( 1.18, 0.9 ) ) ), box( who + vec2( 0.0, 0.47 ), vec2( 0.235, 0.31 ), 0.16, 0.02 ) ) * step( 0.22, dice );
        float eyes = ( smoothstep( 0.022, 0.006, length( who - vec2( 0.045, 0.02 ) ) ) + smoothstep( 0.022, 0.006, length( who - vec2( -0.045, 0.02 ) ) ) ) * step( 0.22, dice );
        float flicker = 0.75 + 0.25 * sin( uAge * 31.0 + n * 2.0 ) * step( 0.7, fract( dice * 3.7 ) );
        light += WARM * pane * ( 1.0 - 0.93 * person ) * ( 0.5 + 0.35 * smoke ) * flicker * 1.15;
        light += COLD * eyes * pane * 3.5;
        light += COLD * ( frame - pane ) * 0.5;
        // Panels, a stripe along its whole length, and the light along its roof.
        light += COLD * ( 0.10 + 0.34 * smoke * smoke ) * ( 1.0 - frame ) * ( 1.0 - gap );
        light += COLD * smoothstep( 0.05, 0.02, abs( vAt.y - 0.86 ) ) * 0.55;
        light += COLD * smoothstep( 0.35, 0.0, ${(TRACK.low + HIGH).toFixed(2)} - vAt.y ) * 0.6;
        light *= 1.0 - 0.7 * gap;
      } else if ( vFace.z > 0.5 ) {
        vec2 at = vec2( vAt.x, vAt.y );
        float glass = box( at - vec2( 0.0, 1.95 ), vec2( 1.12, 0.52 ), 0.16, 0.02 );
        light += COLD * ( 0.18 + 0.3 * smoke ) * ( 1.0 - 0.8 * glass );
        light += COLD * ( box( at - vec2( 0.0, 1.95 ), vec2( 1.2, 0.6 ), 0.2, 0.02 ) - glass ) * 0.9;
        light += WARM * box( at - vec2( 0.0, 2.78 ), vec2( 0.62, 0.13 ), 0.03, 0.02 ) * ( 0.6 + 0.8 * step( 0.45, texture2D( uNoise, at * vec2( 0.9, 0.2 ) + uSeed ).r ) );
        // The driver has no face.
        vec2 who = at - vec2( 0.34, 1.86 );
        light += WARM * glass * 0.22 * ( 1.0 - max( smoothstep( 0.17, 0.13, length( who * vec2( 1.15, 0.9 ) ) ), box( who + vec2( 0.0, 0.5 ), vec2( 0.32, 0.32 ), 0.2, 0.02 ) ) );
        for ( float s = -1.0; s < 2.0; s += 2.0 ) {
          float far = length( at - vec2( s * 0.98, 0.62 ) );
          light += vec3( 1.0, 0.94, 0.80 ) * ( smoothstep( 0.17, 0.11, far ) * 9.0 + 0.09 / ( far * far + 0.06 ) );
        }
      } else light += COLD * 0.12 * smoke;
      light += COLD * rim * 0.32 * smoke;
      light *= whole * ( 0.30 + 0.42 * streaks );
    `, /* glsl */ `
      float loose = smoothstep( 6.0, ${LONG.toFixed(1)}, - position.z );
      vec2 swirl = vec2( textureLod( uNoise, vec2( position.z * 0.03 + uAge * 0.6, position.y * 0.05 ), 3.0 ).r, textureLod( uNoise, vec2( position.z * 0.03 + uAge * 0.6, position.y * 0.05 + 0.4 ), 3.0 ).g ) - 0.5;
      at.xy += swirl * loose * 1.5;
    `));

    // The headlights light up the damp air in front of it.
    const beams = new THREE.Mesh(new THREE.PlaneGeometry(9, 7).translate(0, 0.8, 0.12), material(/* glsl */ `
      vec2 at = vAt.xy;
      float near = 0.0;
      for ( float s = -1.0; s < 2.0; s += 2.0 ) {
        vec2 off = at - vec2( s * 0.98, 0.62 );
        near += 0.16 / ( dot( off, off ) * 3.0 + 0.16 ) + 0.10 * exp( - abs( off.y ) * 9.0 ) * exp( - abs( off.x ) * 0.9 );
      }
      vec2 edge = vec2( abs( at.x ) / 4.5, abs( at.y - 0.8 ) / 3.5 );
      light += vec3( 0.80, 0.92, 0.90 ) * near * 0.3 * smoothstep( 1.0, 0.45, edge.x ) * smoothstep( 1.0, 0.45, edge.y );
    `));
    for (const mesh of [shell, beams]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.group.add(mesh);
    }
    this.group.position.x = TRACK.x;
    this.group.visible = false;
  }

  /** It will reach this place, measured along the track, in `seconds`. */
  start(z: number, seconds: number): void {
    this.front = z - SPEED * seconds;
    this.look.uSeed.value = this.random();
    this.look.uAge.value = 0;
    this.running = true;
    this.place();
  }

  /** Returns where its nose is while it runs, along the track. */
  update(dt: number): number | null {
    if (!this.running) return null;
    this.front += SPEED * dt;
    this.look.uAge.value += dt;
    if (this.front - LONG > GONE) this.clear();
    else this.place();
    return this.front;
  }

  clear(): void {
    this.running = false;
    this.group.visible = false;
  }

  private place(): void {
    this.group.visible = true;
    this.group.position.z = this.front;
    // It takes shape out of the dark.
    this.look.uFade.value = Math.min(1, this.look.uAge.value / 0.5);
  }
}
