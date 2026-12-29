import * as THREE from 'three';
import type { Drawing } from './preparing';

/** Sizes of the blurred copies, compared to the screen. */
const SIZES = [1 / 4, 1 / 8, 1 / 16, 1 / 32] as const;
/** Seconds the shutter of the imaginary film camera stays open. */
const SHUTTER = 1 / 95;
/** Longest smear, as a share of the screen's width. */
const LONGEST = 0.016;

const FULL_SCREEN = 'varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const HASH = /* glsl */ `
  float hash( vec2 p ) {
    vec3 q = fract( vec3( p.xyx ) * 0.1031 );
    q += dot( q, q.yzx + 33.33 );
    return fract( ( q.x + q.y ) * q.z );
  }
  // Darker towards the edges.
  float edges( vec2 p ) {
    return 1.0 - 0.44 * smoothstep( 0.45, 1.0, length( ( p - vec2( 0.5, 0.52 ) ) * vec2( 1.25, 1.1 ) ) );
  }`;

export interface Shot {
  readonly camera: THREE.PerspectiveCamera;
  /** Seconds since the last picture. 0 while everything stands still. */
  readonly dt: number;
  /** How much of the camera's movement smears the picture, 0 to 1. */
  readonly smear: number;
  /** Where the gun is on screen, from -1 to 1. It moves along with the camera, so it stays sharp. */
  readonly gun: THREE.Vector3 | null;
}

const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ vertexShader: FULL_SCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });

/** What a film camera adds to the finished picture: a soft glow, grain, dark edges and a smear when it turns. */
export class Film {
  /** 0 is in focus, 1 fully out of focus: the scene behind a menu. */
  soft = 0;
  /** False leaves out all but the dark edges and the grain, for slow computers. */
  rich = true;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2));
  private picture: THREE.FramebufferTexture | null = null;
  private readonly small = SIZES.map(() => target());
  private readonly glow = SIZES.map(() => target());
  private readonly buffer = new THREE.Vector2();
  private readonly before = new THREE.Quaternion();
  private readonly turned = new THREE.Quaternion();
  private readonly turn = new THREE.Matrix4();
  private frame = 0;

  private readonly pick = material(/* glsl */ `
    uniform sampler2D uFrom;
    uniform vec2 uStep;
    uniform float uSoft;
    varying vec2 at;
    vec3 bright( vec2 p ) {
      vec3 c = texture2D( uFrom, p ).rgb;
      c *= c;
      // Only what shines glows: lamps, eyes, lasers. Out of focus everything spreads.
      return c * mix( smoothstep( 0.24, 0.85, max( c.r, max( c.g, c.b ) ) ), 1.0, uSoft );
    }
    void main() {
      gl_FragColor = vec4( 0.25 * ( bright( at + uStep * vec2( -1.0, -1.0 ) ) + bright( at + uStep * vec2( 1.0, -1.0 ) ) + bright( at + uStep * vec2( -1.0, 1.0 ) ) + bright( at + uStep ) ), 1.0 );
    }`, { uFrom: { value: null }, uStep: { value: new THREE.Vector2() }, uSoft: { value: 0 } });
  private readonly shrink = material(/* glsl */ `
    uniform sampler2D uFrom;
    uniform vec2 uStep;
    varying vec2 at;
    void main() {
      vec3 sum = texture2D( uFrom, at ).rgb * 4.0;
      sum += texture2D( uFrom, at + uStep * vec2( -1.0, -1.0 ) ).rgb + texture2D( uFrom, at + uStep * vec2( 1.0, -1.0 ) ).rgb + texture2D( uFrom, at + uStep * vec2( -1.0, 1.0 ) ).rgb + texture2D( uFrom, at + uStep ).rgb;
      gl_FragColor = vec4( sum / 8.0, 1.0 );
    }`, { uFrom: { value: null }, uStep: { value: new THREE.Vector2() } });
  private readonly spread = material(/* glsl */ `
    uniform sampler2D uOwn, uWider;
    uniform vec2 uStep;
    uniform float uShare;
    varying vec2 at;
    void main() {
      vec3 sum = vec3( 0.0 );
      for ( int x = -1; x <= 1; x ++ ) for ( int y = -1; y <= 1; y ++ ) {
        float w = ( x == 0 ? 2.0 : 1.0 ) * ( y == 0 ? 2.0 : 1.0 );
        sum += w * texture2D( uWider, at + uStep * vec2( float( x ), float( y ) ) ).rgb;
      }
      gl_FragColor = vec4( mix( texture2D( uOwn, at ).rgb, sum / 16.0, uShare ), 1.0 );
    }`, { uOwn: { value: null }, uWider: { value: null }, uStep: { value: new THREE.Vector2() }, uShare: { value: 0 } });
  private readonly develop = material(/* glsl */ `
    uniform sampler2D uPicture, uGlow;
    uniform mat4 uTurn;
    uniform vec2 uHalf;
    uniform vec3 uGun;
    uniform float uSmear, uSoft, uSeed;
    varying vec2 at;
    ${HASH}
    void main() {
      float noise = hash( gl_FragCoord.xy + uSeed );
      vec3 picture = texture2D( uPicture, at ).rgb;
      if ( uSmear > 0.0 ) {
        // Where this spot was before the camera turned.
        vec3 was = ( uTurn * vec4( ( at * 2.0 - 1.0 ) * uHalf, -1.0, 0.0 ) ).xyz;
        vec2 way = ( was.xy / ( - was.z * uHalf ) * 0.5 + 0.5 - at ) * uSmear;
        way *= min( 1.0, ${LONGEST.toFixed(4)} / max( length( way ), 1e-6 ) );
        // The gun reaches from its muzzle down to the corner.
        vec2 along = vec2( 0.42, -1.0 );
        vec2 off = ( at * 2.0 - 1.0 ) - uGun.xy;
        off -= along * max( 0.0, dot( off, along ) / dot( along, along ) );
        way *= mix( 1.0, smoothstep( 0.30, 0.75, length( off ) ), uGun.z );
        if ( dot( way, way ) > 4e-7 ) {
          for ( int i = 1; i < 7; i ++ ) picture += texture2D( uPicture, at + way * ( ( float( i ) - 0.5 + noise - 0.5 ) / 6.0 - 0.5 ) ).rgb;
          picture /= 7.0;
        }
      }
      vec3 glow = texture2D( uGlow, at ).rgb;
      vec3 light = picture * picture;
      light += glow * 0.55 * ( 1.0 - light );
      light = mix( light, glow * 0.62, uSoft );
      picture = sqrt( light );
      picture *= edges( at );
      // Grain shows in the dark and the middle tones, never on what is bright.
      float grey = dot( picture, vec3( 0.3, 0.59, 0.11 ) );
      picture += ( noise - 0.5 ) * 0.052 * ( 1.0 - smoothstep( 0.25, 0.8, grey ) ) * ( 0.35 + smoothstep( 0.0, 0.08, grey ) * 0.65 );
      gl_FragColor = vec4( picture, 1.0 );
    }`, {
    uPicture: { value: null }, uGlow: { value: this.glow[0]!.texture }, uTurn: { value: this.turn }, uHalf: { value: new THREE.Vector2() },
    uGun: { value: new THREE.Vector3() }, uSmear: { value: 0 }, uSoft: { value: 0 }, uSeed: { value: 0 },
  });
  /** Multiplied with the picture where it is, without copying it first. */
  private readonly thin = material(`
    uniform float uSeed;
    varying vec2 at;
    ${HASH}
    void main() { gl_FragColor = vec4( vec3( edges( at ) * ( 1.0 - 0.10 * hash( gl_FragCoord.xy + uSeed ) ) ), 1.0 ); }`, { uSeed: { value: 0 } });

  constructor() {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    Object.assign(this.thin, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor });
  }

  render(renderer: THREE.WebGLRenderer, { camera, dt, smear, gun }: Shot): void {
    // Another pattern of grain for every picture, but none that runs forever.
    if (dt > 0) this.frame = (this.frame + 1) % 64;
    const seed = this.frame * 17.31;
    this.turned.copy(this.before).invert().multiply(camera.quaternion);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(this.turned.w)));
    this.before.copy(camera.quaternion);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    if (!this.rich && this.soft === 0) {
      this.thin.uniforms.uSeed!.value = seed;
      this.draw(renderer, this.thin, null);
      renderer.autoClear = autoClear;
      return;
    }
    renderer.getDrawingBufferSize(this.buffer);
    this.fit();
    renderer.copyFramebufferToTexture(this.picture!);

    const { pick, shrink, spread, develop, small, glow } = this;
    pick.uniforms.uFrom!.value = this.picture;
    (pick.uniforms.uStep!.value as THREE.Vector2).set(1 / this.buffer.x, 1 / this.buffer.y);
    pick.uniforms.uSoft!.value = this.soft;
    this.draw(renderer, pick, small[0]!);
    const step = (one: THREE.ShaderMaterial, of: THREE.WebGLRenderTarget) => (one.uniforms.uStep!.value as THREE.Vector2).set(1 / of.width, 1 / of.height);
    for (let i = 1; i < small.length; i++) {
      shrink.uniforms.uFrom!.value = small[i - 1]!.texture;
      step(shrink, small[i - 1]!);
      this.draw(renderer, shrink, small[i]!);
    }
    spread.uniforms.uShare!.value = 0.62 + 0.1 * this.soft;
    for (let i = small.length - 2; i >= 0; i--) {
      const wider = i === small.length - 2 ? small[i + 1]! : glow[i + 1]!;
      spread.uniforms.uOwn!.value = small[i]!.texture;
      spread.uniforms.uWider!.value = wider.texture;
      step(spread, wider);
      this.draw(renderer, spread, glow[i]!);
    }
    const { uniforms } = develop;
    uniforms.uPicture!.value = this.picture;
    uniforms.uSeed!.value = seed;
    uniforms.uSoft!.value = this.soft;
    // A jump, such as the start of a run, is not a movement.
    uniforms.uSmear!.value = dt > 0 && angle > 2e-4 && angle < 0.35 ? smear * Math.min(1.2, SHUTTER / dt) : 0;
    this.turn.makeRotationFromQuaternion(this.turned);
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    (uniforms.uHalf!.value as THREE.Vector2).set(half * camera.aspect, half);
    (uniforms.uGun!.value as THREE.Vector3).set(gun?.x ?? 0, gun?.y ?? 0, gun ? 1 : 0);
    this.draw(renderer, develop, null);
    renderer.autoClear = autoClear;
  }

  /** What it draws with all its effects, or without them, to be prepared. */
  drawings(rich: boolean): Drawing[] {
    const sheet = (what: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): Drawing => ({ what: new THREE.Mesh(this.quad.geometry, what), camera: this.camera, scene: this.scene, to });
    return rich ? [sheet(this.pick, this.small[0]!), sheet(this.shrink, this.small[1]!), sheet(this.spread, this.glow[0]!), sheet(this.develop, null)] : [sheet(this.thin, null)];
  }

  private draw(renderer: THREE.WebGLRenderer, what: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = what;
    renderer.setRenderTarget(to);
    renderer.render(this.scene, this.camera);
    if (to) renderer.setRenderTarget(null);
  }

  private fit(): void {
    const { x: width, y: height } = this.buffer;
    if (this.picture?.image.width === width && this.picture.image.height === height) return;
    this.picture?.dispose();
    this.picture = new THREE.FramebufferTexture(width, height);
    this.picture.minFilter = this.picture.magFilter = THREE.LinearFilter;
    for (const list of [this.small, this.glow]) list.forEach((one, i) => one.setSize(Math.max(1, Math.round(width * SIZES[i]!)), Math.max(1, Math.round(height * SIZES[i]!))));
  }
}

const target = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
