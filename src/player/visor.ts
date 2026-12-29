import * as THREE from 'three';
import type { Drawing } from '../world/preparing';
import { CLAWS, PAINTINGS, type Painting, type PaintingName } from './visorDamage';
import type { Painted } from './visorWorker';
import { LENS } from '../config/weapons';
import { shared } from '../world/shared';

/** What has happened to the visor. Everything runs from 0, nothing, to 1. */
export interface VisorState {
  cracked: number;
  /** Blood at the edges, and with it dimmer colours. */
  blood: number;
  /** Drops of someone else's blood. They run off again. */
  spray: number;
  /** Acid eating into the glass. */
  acid: number;
  /** Thick yellow poison running down the glass. At 1 it covers everything. */
  vomit: number;
  /** Drops of water after falling into a puddle. */
  wet: number;
  /** Frost creeping in from the edges. */
  cold: number;
  /** The moment of being hurt. */
  hurt: number;
  /** Darkness closing in from the edges. */
  dark: number;
  /** One eye at the scope: everything around the lens is out of focus. */
  scope: number;
}

const CLEAN: Readonly<VisorState> = { cracked: 0, blood: 0, spray: 0, acid: 0, vomit: 0, wet: 0, cold: 0, hurt: 0, dark: 0, scope: 0 };

/** One blow of a hand with claws, left in blood on the glass. */
interface Slash {
  age: number;
  /** 1 comes from the right, -1 from the left. */
  from: number;
  turn: number;
  /** Its place on the glass, and its size. */
  readonly at: THREE.Vector3;
  /** 1 fresh, 0 gone. */
  fresh: number;
  /** Seconds it stays as it is, and then takes to run off. */
  stays: number;
  fades: number;
}
const SLASHES = 4;

/** Everything that is painted on it beforehand. */
type Paint = Record<PaintingName, { value: THREE.Texture }>;

function paintAll(): Promise<Record<PaintingName, Painting>> {
  const paintHere = () => Object.fromEntries(Object.entries(PAINTINGS).map(([name, paint]) => [name, paint()])) as Record<PaintingName, Painting>;
  return new Promise((resolve) => {
    try {
      const worker = new Worker(new URL('./visorWorker.ts', import.meta.url), { type: 'module', name: 'visor' });
      const done: Partial<Record<PaintingName, Painting>> = {};
      worker.onmessage = ({ data }: MessageEvent<Painted>) => {
        done[data.name] = data.painting;
        if (Object.keys(done).length < Object.keys(PAINTINGS).length) return;
        worker.terminate();
        resolve(done as Record<PaintingName, Painting>);
      };
      worker.onerror = () => resolve(paintHere());
    } catch {
      resolve(paintHere());
    }
  });
}

function textureOf({ size, pixels }: Painting): THREE.Texture {
  // Thick poison repeats without a seam, everything else is there once.
  const exact = pixels instanceof Float32Array;
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat, exact ? THREE.FloatType : THREE.UnsignedByteType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = exact ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = !exact;
  texture.wrapS = texture.wrapT = exact ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** The glass in front of the player's eyes. It bends and stains the finished picture, and costs nothing while it is clean. */
export class Visor {
  readonly state: VisorState = { ...CLEAN };
  /** Where the middle of the scope's lens is on screen, from -1 to 1. */
  readonly lens = new THREE.Vector3();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly glass: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly slashes: Slash[] = Array.from({ length: SLASHES }, () => ({ age: 0, from: 1, turn: 0, at: new THREE.Vector3(), fresh: 0, stays: 1, fades: 1 }));
  private copy: THREE.FramebufferTexture | null = null;
  private readonly buffer = new THREE.Vector2();

  /** Has everything painted that can be on the glass. */
  static async make(): Promise<Visor> {
    const paintings = await paintAll();
    return new Visor(Object.fromEntries(Object.entries(paintings).map(([name, painting]) => [name, { value: textureOf(painting) }])) as Paint);
  }

  private constructor(paint: Paint) {
    const values = Object.fromEntries(['uCracked', 'uBlood', 'uSpray', 'uAcid', 'uVomit', 'uWet', 'uCold', 'uHurt', 'uDark', 'uScope', 'uTime'].map((name) => [name, { value: 0 }]));
    this.glass = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: { ...values, ...paint, uPicture: { value: null }, uShape: { value: 1 }, uLens: { value: this.lens }, uGore: shared.uGore, uSlash: { value: this.slashes.map(() => new THREE.Vector4()) }, uSlashAt: { value: this.slashes.map(({ at }) => at) } },
        vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
        // The picture is already tone mapped and ready for the screen, so nothing is converted here.
        fragmentShader: /* glsl */ `
          uniform sampler2D uPicture, uCracks, uBloodMap, uDrops, uAcidMap, uClaws, uPoison;
          // Each slash: seconds since it landed, the side it came from, its turn, and how fresh it is.
          uniform vec4 uSlash[ ${SLASHES} ];
          uniform vec3 uSlashAt[ ${SLASHES} ];
          uniform vec3 uLens;
          uniform float uCracked, uBlood, uSpray, uAcid, uVomit, uWet, uCold, uHurt, uDark, uScope, uTime, uShape, uGore;
          varying vec2 at;

          float bloodAt( vec2 p ) { return texture2D( uBloodMap, vec2( p.x, 1.0 - p.y ) ).r; }

          // Height of the blood that the claws have left. Above 0 there is some.
          float clawsAt( vec2 p ) {
            float most = 0.0;
            for ( int i = 0; i < ${SLASHES}; i ++ ) {
              vec4 slash = uSlash[ i ];
              if ( slash.w <= 0.0 ) continue;
              vec2 q = ( p - 0.5 ) * vec2( uShape, -1.0 ) / 1.42 - uSlashAt[ i ].xy;
              q.x *= slash.y;
              float c = cos( slash.z ), s = sin( slash.z );
              q = vec2( c * q.x - s * q.y, s * q.x + c * q.y ) / uSlashAt[ i ].z;
              vec2 map = texture2D( uClaws, q + 0.5 ).rg * step( abs( q.x ), 0.499 ) * step( abs( q.y ), 0.499 );
              // It is torn open along its length within a blink, and then the blood starts to run.
              float along = dot( q, vec2( ${CLAWS.along[0]}, ${CLAWS.along[1]} ) ) / ${(CLAWS.reach * 2).toFixed(2)} + 0.5;
              float there = smoothstep( along - 0.02, along + 0.02, slash.x * 11.0 - 0.02 );
              float run = 1.0 - exp( - max( 0.0, slash.x - 0.08 ) * 0.95 );
              there *= smoothstep( map.g - 0.03, map.g, run + 0.03 );
              most = max( most, ( map.r - mix( 0.98, 0.20, slash.w ) ) * there );
            }
            return most;
          }

          // Height of the poison: thick tongues that crawl down, each at its own speed, with lumps in them.
          float vomitAt( vec2 p ) {
            vec2 q = vec2( p.x * uShape, p.y );
            q.x += 0.012 * sin( p.y * 7.0 + 1.0 ) + 0.006 * sin( p.y * 17.0 + q.x * 5.0 );
            float tongues = texture2D( uPoison, vec2( q.x * 0.62, - q.y * 0.42 - uTime * 0.03 ) ).r;
            float runs = texture2D( uPoison, vec2( q.x * 1.35 + 0.37, - q.y * 0.62 - uTime * 0.085 ) ).r;
            float lumps = texture2D( uPoison, vec2( q.x * 1.10, - q.y * 1.10 - uTime * 0.06 ) + 0.61 ).g;
            // More of it at the top, where it comes from.
            return 0.48 * tongues + 0.30 * runs + 0.22 * lumps + 0.22 * ( p.y - 0.5 );
          }

          void main() {
            // The damage keeps its shape on wide and narrow screens.
            vec2 square = ( at - 0.5 ) * vec2( uShape, 1.0 ) / max( uShape, 1.0 ) + 0.5;
            vec2 bend = vec2( 0.0 );
            vec3 shine = vec3( 0.0 );

            vec4 crack = texture2D( uCracks, vec2( square.x, 1.0 - square.y ) );
            vec2 tilt = ( crack.rg - 0.502 ) * uCracked;
            tilt *= step( 0.012, length( tilt ) );
            bend += tilt * 0.034;
            float line = crack.b * uCracked;

            float drops = 0.0;
            if ( uWet > 0.0 ) {
              // Each drop is a small lens that shows the room upside down.
              vec3 drop = texture2D( uDrops, vec2( square.x, 1.0 - square.y ) ).rgb;
              vec2 round = ( drop.rg - 0.502 ) * vec2( 2.0, -2.0 );
              float dry = 0.9 - 0.85 * uWet;
              drops = smoothstep( dry, dry + 0.05, drop.b );
              bend -= round * drops * 0.11;
              shine += vec3( 0.07, 0.085, 0.09 ) * drops * smoothstep( 0.45, 0.85, dot( round, vec2( -0.5, 0.75 ) ) );
            }

            float acid = 0.0, burnt = 0.0, eaten = 0.0;
            if ( uAcid > 0.0 ) {
              vec2 p = vec2( at.x + 0.004 * sin( at.y * 23.0 + uTime * 1.7 ), 1.0 - at.y );
              float h = texture2D( uAcidMap, p ).r;
              vec2 slope = vec2( texture2D( uAcidMap, p + vec2( 0.006, 0.0 ) ).r - h, h - texture2D( uAcidMap, p + vec2( 0.0, 0.006 ) ).r );
              float level = 1.0 - 0.86 * uAcid;
              acid = smoothstep( level, level + 0.09, h );
              eaten = smoothstep( level, level + 0.55, h );
              // The glass scorches around it.
              burnt = smoothstep( level - 0.22, level, h ) * ( 1.0 - 0.8 * acid );
              bend += slope * acid * 0.55;
              shine += vec3( 0.10, 0.12, 0.06 ) * acid * smoothstep( 0.03, 0.16, slope.y - 0.4 * slope.x );
              // Bubbles that swell and burst.
              vec3 bubble = texture2D( uDrops, fract( p * vec2( 2.6, 1.7 ) + 0.3 ) ).rgb;
              float size = fract( uTime * 0.7 + floor( bubble.b * 9.0 ) * 0.37 + p.x );
              float swell = smoothstep( 0.5 * size, 0.5 * size + 0.08, bubble.b );
              bend += ( bubble.rg - 0.502 ) * swell * acid * 0.05;
              shine += vec3( 0.07, 0.09, 0.03 ) * acid * swell * smoothstep( 0.35, 0.8, dot( ( bubble.rg - 0.5 ) * 2.0, vec2( -0.5, -0.8 ) ) );
            }

            float poison = 0.0, filth = 0.0;
            vec2 pour = vec2( 0.0 );
            if ( uVomit > 0.0 ) {
              filth = vomitAt( at );
              pour = vec2( vomitAt( at + vec2( 0.005, 0.0 ) ) - filth, vomitAt( at + vec2( 0.0, 0.008 ) ) - filth );
              float rim = 0.90 - 0.92 * uVomit;
              poison = smoothstep( rim, rim + 0.022, filth );
              filth = smoothstep( rim, rim + 0.34, filth );
              bend += pour * poison * 0.9;
            }

            // Blood: thick in the middle of each drop, rounded at its rim.
            float level = 1.02 - max( uBlood, uSpray ) * 0.72;
            float h = bloodAt( at );
            float blood = max( uBlood, uSpray ) > 0.0 ? smoothstep( level, level + 0.07, h ) : 0.0;
            vec2 slope = 0.35 * vec2( bloodAt( at + vec2( 0.005, 0.0 ) ) - bloodAt( at - vec2( 0.005, 0.0 ) ), bloodAt( at + vec2( 0.0, 0.005 ) ) - bloodAt( at - vec2( 0.0, 0.005 ) ) );
            bend += slope * blood * 0.10;

            float cut = clawsAt( at );
            vec2 cutSlope = vec2( 0.0 );
            float torn = smoothstep( 0.0, 0.07, cut );
            if ( cut > 0.0 ) {
              cutSlope = vec2( clawsAt( at + vec2( 0.0022, 0.0 ) ) - cut, clawsAt( at + vec2( 0.0, 0.0035 ) ) - cut );
              bend += cutSlope * 0.12;
            }

            vec2 seen = clamp( at + bend, 0.001, 0.999 );
            vec3 picture;
            vec2 lensAway = ( at - 0.5 - uLens.xy * 0.5 ) * vec2( uShape, 1.0 );
            float fromLens = length( lensAway );
            float beside = uScope * smoothstep( ${(LENS * 0.97).toFixed(4)}, ${(LENS * 1.25).toFixed(4)}, fromLens );
            if ( uAcid > 0.0 || uVomit > 0.0 || uHurt > 0.3 || beside > 0.01 ) {
              // Out of focus.
              float far = 0.012 * max( max( max( uAcid * ( 0.3 + acid ), uVomit * ( 0.25 + 1.5 * poison ) ), ( uHurt - 0.3 ) * 0.7 ), beside * 0.45 );
              picture = vec3( 0.0 );
              for ( int i = 0; i < 20; i ++ ) {
                float turn = float( i ) * 2.39996;
                picture += texture2D( uPicture, seen + vec2( cos( turn ), sin( turn ) * uShape ) * far * sqrt( float( i ) / 19.0 ) ).rgb;
              }
              picture /= 20.0;
            } else {
              // Broken edges split the light into colours a little.
              vec2 split = tilt * 0.006 + slope * blood * 0.01;
              picture = vec3( texture2D( uPicture, seen + split ).r, texture2D( uPicture, seen ).g, texture2D( uPicture, seen - split ).b );
            }

            // The lens is darker towards its rim, and little is seen of what lies outside it.
            picture *= 1.0 - uScope * ( 0.6 * smoothstep( ${(LENS * 0.72).toFixed(4)}, ${(LENS * 0.99).toFixed(4)}, fromLens ) * ( 1.0 - beside ) + 0.72 * beside );
            // The black crescent of a real scope: it closes in from one side when a shot knocks the gun away from your eye,
            // and from all sides while your eye is still on its way.
            float eye = length( lensAway + uLens.xy * vec2( uShape, 1.0 ) * 2.4 );
            float pupil = ${LENS.toFixed(4)} * ( 0.35 + 0.72 * smoothstep( 0.55, 1.0, uScope ) );
            picture *= 1.0 - 0.96 * smoothstep( 0.45, 0.6, uScope ) * smoothstep( pupil * 0.93, pupil * 1.12, eye ) * ( 1.0 - beside );

            // Hurt: colours drain away and the edges close in.
            float grey = dot( picture, vec3( 0.3, 0.59, 0.11 ) );
            picture = mix( picture, vec3( grey ), 0.42 * uBlood );
            float middle = length( ( at - 0.5 ) * vec2( 1.0, 0.9 ) );
            picture *= 1.0 - uBlood * ( 0.10 + 0.55 * smoothstep( 0.35, 0.75, middle ) );
            picture = mix( picture, mix( vec3( 0.03 ), vec3( 0.42, 0.02, 0.01 ), uGore ) * ( 0.25 + grey ), uHurt * smoothstep( 0.18, 0.72, middle ) );

            // Cracks catch the light around them.
            float around = 0.25 * ( texture2D( uPicture, at + vec2( 0.05, 0.02 ) ).g + texture2D( uPicture, at - vec2( 0.05, 0.02 ) ).g + texture2D( uPicture, at + vec2( -0.02, 0.07 ) ).g + grey );
            picture = mix( picture, picture * 0.45 + vec3( 0.75, 0.86, 0.88 ) * ( 0.10 + 0.95 * around ), line * 0.85 );

            float thick = smoothstep( level, level + 0.4, h );
            vec3 through = picture * vec3( 0.44, 0.03, 0.022 ) * mix( 1.0, 0.22, thick ) + vec3( 0.022, 0.001, 0.0008 );
            through += vec3( 0.55, 0.42, 0.40 ) * smoothstep( 0.012, 0.05, slope.y - slope.x * 0.4 ) * ( 0.10 + around * 0.5 );
            // Without gore the glass only fogs up with soot.
            through = mix( picture * mix( 0.62, 0.3, thick ), through, uGore );
            picture = mix( picture, through, blood * 0.96 );

            // Fresh blood: bright where it is thin, dark where it is thick, wet all over.
            float deep = smoothstep( 0.0, 0.62, cut );
            vec3 fresh = mix( vec3( 0.52, 0.020, 0.016 ), vec3( 0.17, 0.004, 0.005 ), deep ) * ( 0.6 + 0.7 * around );
            fresh = mix( picture * vec3( 0.80, 0.07, 0.05 ) + fresh * 0.45, fresh, smoothstep( 0.03, 0.30, cut ) );
            fresh += vec3( 0.80, 0.62, 0.60 ) * smoothstep( 0.05, 0.16, - cutSlope.y - cutSlope.x * 0.5 ) * ( 0.03 + around * 0.40 );
            // Without gore the claws only scratch the glass: pale lines that catch the light.
            fresh = mix( picture * 0.7 + vec3( 0.62, 0.66, 0.68 ) * ( 0.05 + 0.4 * around ) * ( 0.35 + 0.65 * smoothstep( 0.22, 0.02, cut ) ), fresh, uGore );
            picture = mix( picture, fresh, torn * 0.97 );

            picture *= mix( vec3( 1.0 ), vec3( 0.30, 0.20, 0.10 ), burnt * 0.85 );
            // Thin at its rim, thicker and darker towards the middle.
            picture = mix( picture, picture * mix( vec3( 0.86, 0.95, 0.42 ), vec3( 0.55, 0.62, 0.12 ), eaten ) + vec3( 0.012, 0.017, 0.001 ), acid );
            if ( poison > 0.0 ) {
              // Light still comes through where it is thin.
              vec3 thin = picture * vec3( 0.95, 0.74, 0.16 ) + vec3( 0.030, 0.021, 0.001 );
              vec3 fat = vec3( 0.36, 0.255, 0.030 ) * ( 0.16 + 1.05 * around ) + picture * vec3( 0.12, 0.09, 0.02 );
              fat *= 0.62 + 0.75 * texture2D( uPoison, at * vec2( uShape, 1.0 ) * vec2( 1.7, 0.9 ) + vec2( 0.2, - uTime * 0.1 ) ).g;
              vec3 slop = mix( thin, fat, smoothstep( 0.04, 0.5, filth ) );
              slop += vec3( 0.95, 0.86, 0.55 ) * smoothstep( 0.008, 0.04, pour.y - 0.5 * pour.x ) * ( 0.05 + 0.42 * around );
              slop *= 1.0 - 0.35 * smoothstep( 0.0, 0.05, - pour.y );
              // Without gore it stays, but as grey sludge.
              picture = mix( picture, mix( vec3( dot( slop, vec3( 0.4 ) ) ), slop, 0.45 + 0.55 * uGore ), poison * 0.98 );
            }
            if ( uCold > 0.0 ) {
              // Ferns of ice that grow inwards along the glass.
              float fern = 0.55 * texture2D( uAcidMap, square.yx * vec2( 3.1, 2.3 ) ).r + 0.45 * texture2D( uBloodMap, square * 3.7 ).r;
              float ice = smoothstep( 0.92 - 0.42 * uCold, 1.15 - 0.42 * uCold, middle * 1.25 + 0.30 * fern );
              picture = mix( picture, vec3( grey ) * vec3( 0.80, 1.0, 1.16 ) + vec3( 0.12, 0.20, 0.27 ) * ( 0.35 + around ) * ( 0.5 + fern ), ice * 0.72 );
              picture *= mix( vec3( 1.0 ), vec3( 0.86, 0.98, 1.10 ), uCold * 0.6 );
            }
            picture += shine;
            // What is left to see shrinks to a hole in the middle.
            float open = ( 1.0 - uDark ) * 1.05;
            picture *= uDark > 0.0 ? ( 1.0 - smoothstep( open - 0.42, open, middle ) ) * smoothstep( 1.0, 0.85, uDark ) : 1.0;
            gl_FragColor = vec4( picture, 1.0 );
          }`,
      }),
    );
    this.glass.frustumCulled = false;
    this.scene.add(this.glass);
  }

  get clean(): boolean {
    return Object.values(this.state).every((value) => value < 0.004) && this.slashes.every((s) => s.fresh === 0);
  }

  /** Claws tear across the glass. `from` is the side the hand comes from: -1 left, 1 right. `wild` blows of many hands land anywhere, and the next one wipes them off. */
  slash(from: number, wild = false): void {
    const oldest = this.slashes.reduce((a, b) => (b.fresh < a.fresh || (b.fresh === a.fresh && b.age > a.age) ? b : a));
    const any = (width: number) => (Math.random() - 0.5) * width;
    Object.assign(oldest, { age: 0, from, turn: any(wild ? 1.5 : 0.26), fresh: 1, stays: wild ? 0.25 : 1.5, fades: wild ? 1.1 : 2.6 });
    if (wild) oldest.at.set(any(0.35) + from * 0.16, any(0.34), 0.95 + any(0.5));
    else oldest.at.set(any(0.22) + from * 0.03, any(0.12), 1);
  }

  get drawing(): Drawing {
    return { what: this.glass, camera: this.camera, scene: this.scene };
  }

  /** Redraws the finished picture as seen through the glass. */
  render(renderer: THREE.WebGLRenderer, dt: number): void {
    const { uniforms } = this.glass.material;
    uniforms.uTime!.value += dt;
    this.slashes.forEach((slash, i) => {
      slash.age += dt;
      if (slash.fresh > 0) slash.fresh = Math.min(1, Math.max(0, 1 - (slash.age - slash.stays) / slash.fades));
      (uniforms.uSlash!.value as THREE.Vector4[])[i]!.set(slash.age, slash.from, slash.turn, slash.fresh);
    });
    if (this.clean) return;
    const { cracked, blood, spray, acid, vomit, wet, cold, hurt, dark, scope } = this.state;
    for (const [name, value] of Object.entries({ uCracked: cracked, uBlood: blood, uSpray: spray, uAcid: acid, uVomit: vomit, uWet: wet, uCold: cold, uHurt: hurt, uDark: dark, uScope: scope })) uniforms[name]!.value = value;
    renderer.getDrawingBufferSize(this.buffer);
    const { x: width, y: height } = this.buffer;
    if (this.copy?.image.width !== width || this.copy.image.height !== height) {
      this.copy?.dispose();
      this.copy = new THREE.FramebufferTexture(width, height);
      this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter;
      uniforms.uPicture!.value = this.copy;
      uniforms.uShape!.value = width / height;
    }
    renderer.copyFramebufferToTexture(this.copy);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
  }

  reset(): void {
    Object.assign(this.state, CLEAN);
    for (const slash of this.slashes) slash.fresh = 0;
  }
}
