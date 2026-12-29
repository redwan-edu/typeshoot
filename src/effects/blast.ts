import * as THREE from 'three';
import { EXPRESS, TRACK } from '../config/tuning';
import type { Drawing } from '../world/preparing';
import { shared } from '../world/shared';

/** Drops of water and clouds of spray, along this stretch of the track. */
const DROPS = 1500;
const CLOUDS = 260;
const [NEAR, FAR] = [5, -46];
/** Seconds each of them lasts. */
const DROP_LASTS = 1.15;
const CLOUD_LASTS = 1.9;
/** The wave itself: how far it reaches around the middle of the track, and how long it is, in metres. */
const WIDE = 3.1;
const LONG = 11;

/**
 * The shockwave that the train pushes ahead of itself. A shell of squeezed air shoots along the track and bends whatever is behind it, and there
 * the water leaps up from between the rails. Everything follows from where the wave is, so it can't get out of step.
 */
export class Blast {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    ...shared,
    /** Where it is along the track, in the station's coordinates. */
    uWave: { value: 0 },
  };
  private readonly water: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  /** The wave bends the finished picture, so it is drawn after everything else. */
  private readonly air = new THREE.Scene();
  private readonly shell: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private copy: THREE.FramebufferTexture | null = null;
  private readonly size = new THREE.Vector2();

  constructor(random: () => number = Math.random) {
    this.water = this.makeWater(random);
    this.group.add(this.water);
    this.group.visible = false;
    this.shell = this.makeShell();
    this.air.add(this.shell);
    this.water.frustumCulled = this.shell.frustumCulled = false;
  }

  /** Drops and spray. Each has its place beside the rails, and comes to life when the wave gets there. */
  private makeWater(random: () => number): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
    const geometry = new THREE.InstancedBufferGeometry();
    const flat = new THREE.PlaneGeometry(1, 1);
    geometry.setIndex(flat.index);
    geometry.setAttribute('position', flat.attributes.position!);
    const all = DROPS + CLOUDS;
    const place = new Float32Array(all * 3);
    const own = new Float32Array(all * 4);
    for (let i = 0; i < all; i++) {
      // Most of it comes from the side of the track where you can see it.
      const across = TRACK.free + (random() ** 0.7 * 2.9 - 1.6);
      place.set([across, Math.min(TRACK.edge + 0.45, across) > TRACK.edge ? TRACK.ditch * 0.6 : TRACK.water, NEAR + (FAR - NEAR) * random()], i * 3);
      own.set([random(), random(), random(), i < CLOUDS ? 1 : 0], i * 4);
    }
    geometry.setAttribute('place', new THREE.InstancedBufferAttribute(place, 3));
    geometry.setAttribute('own', new THREE.InstancedBufferAttribute(own, 4));
    geometry.instanceCount = all;
    return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 place;
        attribute vec4 own;
        uniform float uWave;
        uniform vec4 uExpress;
        varying vec2 vAt;
        varying vec4 vOwn;
        varying float vAge, vLit;
        void main() {
          float cloud = own.w;
          float lasts = mix( ${DROP_LASTS.toFixed(2)}, ${CLOUD_LASTS.toFixed(2)}, cloud ) * ( 0.7 + 0.3 * own.y );
          float age = ( place.z - uWave ) / ${EXPRESS.speed.toFixed(1)} - 0.05 * own.x;
          vAge = age / lasts;
          vAt = position.xy * 2.0;
          vOwn = own;
          vLit = 0.0;
          if ( age <= 0.0 || vAge >= 1.0 ) {
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
            return;
          }
          // Thrown up, aside, and dragged along by the wave.
          vec3 speed = mix(
            vec3( ( own.z - 0.36 ) * 4.4, 2.6 + 4.6 * own.x * own.x + 1.2 * own.y, - ( 3.0 + 9.0 * own.y ) ),
            vec3( ( own.z - 0.4 ) * 3.0, 1.6 + 2.4 * own.x, - ( 7.0 + 9.0 * own.y ) ), cloud );
          float drag = mix( 1.1, 2.6, cloud );
          float ran = ( 1.0 - exp( - drag * age ) ) / drag;
          float falls = mix( 9.8, 0.7, cloud );
          vec3 at = place + speed * ran - vec3( 0.0, 0.5 * falls * age * age, 0.0 );
          if ( cloud < 0.5 && at.y < ${TRACK.water.toFixed(2)} ) {
            gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
            return;
          }
          // The light of the train, once it is there.
          vLit = uExpress.z * smoothstep( 2.5, -1.0, uExpress.x - at.z ) * smoothstep( -1.0, 1.0, uExpress.y - at.z );
          vec4 seen = viewMatrix * vec4( at, 1.0 );
          if ( cloud > 0.5 ) {
            float size = mix( 0.35, 1.9, 1.0 - exp( - 2.6 * age ) ) * ( 0.7 + 0.6 * own.z );
            float turn = own.x * 6.28 + age * ( own.y - 0.5 );
            seen.xy += mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) ) * position.xy * size;
          } else {
            // Drawn out along its way.
            vec3 now = speed * exp( - drag * age ) - vec3( 0.0, falls * age, 0.0 );
            vec2 way = ( viewMatrix * vec4( now, 0.0 ) ).xy;
            float fast = length( way );
            way = fast > 0.01 ? way / fast : vec2( 0.0, 1.0 );
            float thick = 0.012 + 0.022 * own.z * own.z;
            seen.xy += way * position.y * ( thick * 2.0 + fast * 0.022 ) + vec2( - way.y, way.x ) * position.x * thick;
          }
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform vec4 uLevels;
        varying vec2 vAt;
        varying vec4 vOwn;
        varying float vAge, vLit;
        void main() {
          float out2 = dot( vAt, vAt );
          if ( out2 > 1.0 ) discard;
          float light = 0.2 + 0.6 * uLevels.x + 0.2 * uLevels.y;
          vec3 lamps = vec3( 1.0, 0.86, 0.62 ) * vLit;
          vec4 colour;
          if ( vOwn.w > 0.5 ) {
            float ragged = texture2D( uNoise, vAt * 0.16 + vOwn.xy + vec2( vAge * 0.06, 0.0 ) ).r * 0.65 + texture2D( uNoise, vAt * 0.42 + vOwn.yz ).g * 0.35;
            float there = smoothstep( 1.0, 0.0, out2 ) * smoothstep( 0.25, 0.75, ragged + 0.25 * ( 1.0 - out2 ) );
            colour = vec4( vec3( 0.115, 0.13, 0.13 ) * light + lamps * 0.13, there * 0.4 * smoothstep( 0.0, 0.05, vAge ) * pow( 1.0 - vAge, 1.4 ) );
          } else {
            colour = vec4( vec3( 0.24, 0.27, 0.27 ) * light + lamps * 0.5, smoothstep( 1.0, 0.2, out2 ) * 0.85 * smoothstep( 1.0, 0.75, vAge ) );
          }
          gl_FragColor = colour;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
  }

  /** The wave itself, steep in front and drawn out behind, like the cone around something faster than sound. */
  private makeShell(): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
    return new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48, 30, true), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { ...this.uniforms, uPicture: { value: null }, uSize: { value: this.size }, uBends: { value: 1 } },
      vertexShader: /* glsl */ `
        uniform float uWave;
        varying vec3 vPlace, vOut;
        varying vec2 vOn;
        void main() {
          // 0 at its front, 1 at its end.
          float s = position.y + 0.5;
          s *= s;
          vec2 around = normalize( position.xz );
          float wide = ${WIDE.toFixed(2)} * pow( s, 0.4 );
          vec3 at = vec3( ${TRACK.free.toFixed(2)} + around.x * wide, 0.1 + around.y * wide, uWave + ${LONG.toFixed(1)} * s );
          vPlace = at;
          vOut = normalize( vec3( around, - 1.6 * ( 1.0 - s ) * ( 1.0 - s ) ) );
          vOn = vec2( atan( around.y, around.x ) * 0.159, s );
          gl_Position = projectionMatrix * viewMatrix * vec4( at, 1.0 );
        }`,
      // The picture is already tone mapped and ready for the screen, so it is passed on as it is.
      fragmentShader: /* glsl */ `
        uniform sampler2D uPicture, uNoise;
        uniform vec2 uSize;
        uniform float uBends;
        varying vec3 vPlace, vOut;
        varying vec2 vOn;
        void main() {
          if ( vPlace.y < ${TRACK.water.toFixed(2)} ) discard;
          float far = length( cameraPosition - vPlace );
          float edge = 1.0 - abs( dot( normalize( vOut ), normalize( cameraPosition - vPlace ) ) );
          // The air is squeezed the most at the front. Behind it follow weaker and weaker waves.
          float squeezed = smoothstep( 0.0, 0.012, vOn.y ) * exp( - vOn.y * 5.0 ) * ( 0.62 + 0.38 * cos( sqrt( vOn.y ) * 34.0 ) );
          squeezed *= ( 0.35 + 0.65 * edge ) * smoothstep( 1.0, 0.7, vOn.y ) * smoothstep( 0.4, 1.8, far );
          vec2 torn = vec2( texture2D( uNoise, vec2( vOn.x * 3.0, vPlace.z * 0.05 ) ).r, texture2D( uNoise, vec2( vOn.x * 3.0 + 0.4, vPlace.z * 0.05 ) ).g ) - 0.5;
          vec2 way = ( viewMatrix * vec4( vOut, 0.0 ) ).xy;
          vec2 bend = ( way * 0.055 + torn * 0.05 ) * squeezed * uBends / ( 0.7 + 0.06 * far );
          vec2 at = gl_FragCoord.xy / uSize;
          // Colours are not bent alike.
          vec3 seen = vec3( texture2D( uPicture, at - bend * 1.12 ).r, texture2D( uPicture, at - bend ).g, texture2D( uPicture, at - bend * 0.88 ).b );
          // Vapour comes and goes where the pressure drops.
          float vapour = squeezed * smoothstep( 0.35, 0.8, texture2D( uNoise, vec2( vOn.x * 5.0, vPlace.z * 0.035 ) ).b + 0.3 * edge );
          seen += vec3( 0.20, 0.225, 0.23 ) * vapour * ( 0.25 + 0.75 * dot( seen, vec3( 0.6 ) ) ) * exp( - far * 0.05 );
          gl_FragColor = vec4( seen, smoothstep( 0.0, 0.08, squeezed ) );
        }`,
    }));
  }

  get drawing(): Drawing {
    return { what: this.shell, camera: new THREE.PerspectiveCamera(), scene: this.air };
  }

  /** Bends what has just been drawn. `calm` for those who get sick from it. `always` even if there is no wave, to get ready. */
  bend(renderer: THREE.WebGLRenderer, camera: THREE.Camera, calm: boolean, always = false): void {
    if (!always && (!this.group.visible || this.uniforms.uWave.value < FAR - 4)) return;
    renderer.getDrawingBufferSize(this.size);
    const { x, y } = this.size;
    if (this.copy?.image.width !== x || this.copy.image.height !== y) {
      this.copy?.dispose();
      this.copy = new THREE.FramebufferTexture(x, y);
      this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter;
      this.shell.material.uniforms.uPicture!.value = this.copy;
    }
    this.shell.material.uniforms.uBends!.value = calm ? 0.35 : 1;
    renderer.copyFramebufferToTexture(this.copy);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.render(this.air, camera);
    renderer.autoClear = autoClear;
  }

  /** `wave` is where it is along the track, or null if there is none. */
  update(wave: number | null): void {
    this.group.visible = wave !== null && wave < NEAR && wave > FAR - EXPRESS.speed * CLOUD_LASTS;
    if (wave !== null) this.uniforms.uWave.value = wave;
  }

  /** The share of the water that is shown. */
  set much(share: number) {
    this.water.geometry.instanceCount = Math.round(CLOUDS + DROPS * share);
  }
}
