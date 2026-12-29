import * as THREE from 'three';
import { shared } from '../world/shared';

interface BurstOptions {
  count: number;
  color: THREE.Color;
  /** Size in metres when new and when gone. */
  size: [number, number];
  life: number;
  /** Metres per second added downwards each second. Negative rises. */
  gravity: number;
  glowing: boolean;
  opacity: number;
  /** Torn like real smoke, instead of round and soft. */
  ragged?: boolean;
}

/** A small reusable puff of sparks or steam. */
export class Burst {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at: Float32Array;
  private readonly speed: Float32Array;
  private readonly age: Float32Array;
  private next = 0;

  constructor(private readonly options: BurstOptions) {
    const { count } = options;
    this.at = new Float32Array(count * 3);
    this.speed = new Float32Array(count * 3);
    this.age = new Float32Array(count).fill(1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('age', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('seed', new THREE.BufferAttribute(Float32Array.from({ length: count }, (_, i) => (i * 0.618034) % 1), 1));
    this.points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        defines: options.ragged ? { RAGGED: '' } : {},
        blending: options.glowing ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uNoise: shared.uNoise,
          uColor: { value: options.color },
          uOpacity: { value: options.opacity },
          uSize: { value: new THREE.Vector2(...options.size) },
          uScale: { value: 1 },
        },
        vertexShader: /* glsl */ `
          attribute float age;
          attribute float seed;
          uniform vec2 uSize;
          uniform float uScale;
          varying float vAge;
          varying float vSeed;
          void main() {
            vAge = age;
            vSeed = seed;
            vec4 seen = modelViewMatrix * vec4( position, 1.0 );
            gl_Position = age < 1.0 ? projectionMatrix * seen : vec4( 2.0, 2.0, 2.0, 1.0 );
            gl_PointSize = mix( uSize.x, uSize.y, age ) * uScale / max( - seen.z, 0.05 );
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          uniform sampler2D uNoise;
          varying float vAge;
          varying float vSeed;
          void main() {
            float soft = smoothstep( 0.5, 0.0, length( gl_PointCoord - 0.5 ) );
            #ifdef RAGGED
              // Every puff is turned its own way, curls slowly, and tears open as it thins out.
              float a = vSeed * 40.0 + vAge * ( vSeed - 0.5 ) * 2.4;
              vec2 at = mat2( cos( a ), sin( a ), - sin( a ), cos( a ) ) * ( gl_PointCoord - 0.5 );
              float curls = texture2D( uNoise, at * 0.42 + vSeed * 7.3 ).r * 0.62 + texture2D( uNoise, at * 1.15 + vSeed * 3.1 ).g * 0.38;
              soft *= smoothstep( 0.22 + 0.24 * vAge, 0.72 + 0.1 * vAge, curls ) * 1.75;
            #endif
            gl_FragColor = vec4( uColor, soft * uOpacity * ( 1.0 - vAge ) );
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  set opacity(value: number) {
    this.points.material.uniforms.uOpacity!.value = value;
  }

  /** Sends out `amount` specks from `origin`, mostly towards `direction` (whose length is the speed). */
  emit(origin: THREE.Vector3, direction: THREE.Vector3, amount: number, spread: number): void {
    for (let i = 0; i < amount; i++) {
      const n = this.next;
      this.next = (this.next + 1) % this.options.count;
      const noise = () => (Math.random() * 2 - 1) * spread;
      this.at.set([origin.x, origin.y, origin.z], n * 3);
      this.speed.set([direction.x + noise(), direction.y + noise(), direction.z + noise()], n * 3);
      this.age[n] = Math.random() * 0.25;
    }
  }

  /** `scale` is how many pixels one metre covers at a distance of one metre. */
  update(dt: number, scale: number): void {
    let alive = false;
    for (let n = 0; n < this.options.count; n++) {
      if (this.age[n]! >= 1) continue;
      alive = true;
      this.age[n]! += dt / this.options.life;
      this.speed[n * 3 + 1]! -= this.options.gravity * dt;
      for (let axis = 0; axis < 3; axis++) this.at[n * 3 + axis]! += this.speed[n * 3 + axis]! * dt;
    }
    this.points.visible = alive;
    if (!alive) return;
    this.points.material.uniforms.uScale!.value = scale;
    this.points.geometry.attributes.position!.needsUpdate = true;
    this.points.geometry.attributes.age!.needsUpdate = true;
  }

  clear(): void {
    this.age.fill(1);
  }
}
