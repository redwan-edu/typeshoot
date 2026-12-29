import * as THREE from 'three';
import { PLATFORM } from '../config/tuning';
import { shared } from '../world/shared';

/** Around, and from its back to its front. */
const AROUND = 120;
const DEEP = 10;
/** Seconds until it has run out, how far it gets, and how high it starts, in metres. */
const LASTS = 1.5;
const FAR = 6.2;
const HIGH = 0.36;
/** Where the barricade stops it. */
const BARRICADE = -0.16;

/** Water or blood thrown up from the floor: a ring that runs outwards, breaks, and flattens. */
export class Wave {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private age = Infinity;

  constructor() {
    const places = new Float32Array((AROUND + 1) * (DEEP + 1) * 3);
    const index: number[] = [];
    for (let a = 0, i = 0; a <= AROUND; a++) for (let d = 0; d <= DEEP; d++, i++) {
      // The angle, and the place in the wave from 0 at its back to 1 at its front.
      places.set([(a / AROUND) * Math.PI * 2, d / DEEP, 0], i * 3);
      if (a < AROUND && d < DEEP) index.push(i, i + DEEP + 1, i + 1, i + 1, i + DEEP + 1, i + DEEP + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uNoise: shared.uNoise, uLevels: shared.uLevels, uAge: { value: 0 }, uRed: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uAge, uRed;
        varying vec3 vPlace;
        varying vec2 vWave;
        varying float vHigh;
        void main() {
          float a = position.x;
          vec2 way = vec2( cos( a ), sin( a ) );
          float own = textureLod( uNoise, way * 0.11 + 0.3, 2.0 ).r;
          float fine = textureLod( uNoise, way * 0.42 + uAge * 0.05, 1.0 ).g;
          float ran = 1.0 - pow( 1.0 - uAge, 1.9 );
          float front = 0.7 + ${(FAR - 0.7).toFixed(2)} * ran * ( 0.82 + 0.36 * own ) * mix( 1.0, 0.55 + 0.5 * ( fine - 0.5 ), uRed );
          float trail = 0.5 + 0.9 * uAge;
          // Steep in front and long behind, with a torn crest.
          float s = position.y;
          float rise = pow( s, 1.7 ) * smoothstep( 1.0, 0.82, s ) * 1.55;
          float high = ${HIGH.toFixed(2)} * ( 1.0 - 0.35 * uRed ) * pow( 1.0 - uAge, 1.5 ) * ( 0.45 + 1.1 * own ) * ( 0.7 + 0.6 * fine );
          vHigh = rise * high;
          vec2 at = way * ( front - trail * ( 1.0 - s ) + 0.16 * rise * high );
          vWave = vec2( a, s );
          vec4 place = modelMatrix * vec4( at.x, 0.012 + vHigh, at.y, 1.0 );
          vPlace = place.xyz;
          gl_Position = projectionMatrix * viewMatrix * place;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform vec4 uLevels;
        uniform float uAge, uRed;
        varying vec3 vPlace;
        varying vec2 vWave;
        varying float vHigh;
        void main() {
          // Over the edge of the platform it falls away, and the barricade stops it.
          if ( vPlace.x < ${PLATFORM.left.toFixed(2)} || vPlace.x > ${PLATFORM.right.toFixed(2)} || vPlace.z > ${BARRICADE.toFixed(2)} ) discard;
          vec3 normal = normalize( cross( dFdx( vPlace ), dFdy( vPlace ) ) );
          if ( normal.y < 0.0 ) normal = - normal;
          vec2 ripple = texture2D( uNoise, vPlace.xz * 0.7 + vec2( uAge * 0.25, vHigh ) ).rg - 0.5;
          normal = normalize( normal + vec3( ripple.x, 0.0, ripple.y ) * 0.9 );
          vec3 eye = normalize( cameraPosition - vPlace );
          float rim = pow( 1.0 - max( 0.0, dot( normal, eye ) ), 3.0 );
          // Froth on the crest and in its trail.
          float froth = texture2D( uNoise, vec2( vWave.x * 1.4, vWave.y * 0.9 + vHigh * 1.8 - uAge * 0.7 ) ).b * 0.5 + texture2D( uNoise, vPlace.xz * 1.7 + vPlace.y * vec2( 1.9, 2.6 ) ).r * 0.5;
          froth = smoothstep( 0.58 - 0.16 * smoothstep( 0.5, 0.86, vWave.y ), 0.78, froth );
          // The lamps overhead shine through and off it.
          vec3 away = reflect( - eye, normal );
          float lamp = pow( max( 0.0, away.y ), 26.0 );
          float light = 0.25 + 0.55 * uLevels.x + 0.2 * uLevels.y;
          vec3 colour = vec3( 0.022, 0.028, 0.027 ) + vec3( 0.045, 0.054, 0.052 ) * rim + vec3( 0.34, 0.37, 0.35 ) * lamp + vec3( 0.105, 0.115, 0.11 ) * froth;
          // Blood is nearly black where it is thick, and hardly froths.
          colour = mix( colour, vec3( 0.013, 0.0005, 0.0004 ) + vec3( 0.016, 0.0016, 0.0014 ) * rim + vec3( 0.20, 0.13, 0.12 ) * lamp + vec3( 0.022, 0.0009, 0.0007 ) * froth, uRed );
          float there = smoothstep( 0.0, 0.35, vWave.y ) * smoothstep( 1.0, 0.9, vWave.y );
          float solid = there * mix( 0.34 + 0.32 * rim + 0.5 * froth, 0.62 + 0.4 * froth, uRed ) * smoothstep( 1.0, 0.6, uAge ) * smoothstep( 0.0, 0.05, vHigh + 0.03 );
          gl_FragColor = vec4( colour * light, min( 0.94, solid ) );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 2;
  }

  /** `red` for a wave of blood. */
  start(at: THREE.Vector3, red = false): void {
    this.age = 0;
    this.mesh.material.uniforms.uRed!.value = red ? 1 : 0;
    this.mesh.position.set(at.x, 0, at.z);
  }

  update(dt: number): void {
    this.age += dt;
    this.mesh.visible = this.age < LASTS;
    if (this.mesh.visible) this.mesh.material.uniforms.uAge!.value = this.age / LASTS;
  }

  clear(): void {
    this.age = Infinity;
    this.mesh.visible = false;
  }
}
