import * as THREE from 'three';
import { EXPRESS, TRACK } from '../config/tuning';
import type { Assets } from './assets';
import { SURFACES, type MaterialSpec } from './materials';
import { shared } from './shared';
import { fewerLights, hasSimpleVersion } from './simple';
import { dress, loadLightMap } from './station';

/** What tools/express.py says about one carriage. Places along it are measured from its rear end. */
export interface CarriageInfo {
  readonly length: number;
  readonly half: number;
  readonly windows: readonly (readonly [number, number])[];
  readonly doors: readonly (readonly [number, number])[];
}

/** One of those who are locked up in the train, in the carriage's own coordinates. */
export interface Passenger {
  readonly carriage: number;
  readonly x: number;
  readonly y: number;
  /** Along the carriage, from its rear end. */
  readonly along: number;
  readonly scale: number;
  /** Which way it faces: the platform, or whoever stands behind the train. */
  readonly faces: 'side' | 'rear';
  /** 0 for those at the window, and one more for every row behind. */
  readonly row: number;
}

/** The inside of the window panes, and how far the floor is above the origin. */
const PANE = 1.318;
const REAR_PANE = 0.035;
const FLOOR = 0.03;
/** Between two rows, in metres. */
const ROWS = 0.4;
/** Height of a carriage's origin above the platform: its wheels stand on the rails. */
const RIDES = 0.035;

/**
 * Where everybody stands. They push against every window and door that can be seen from the platform, and against
 * the last windows of the train. `reach` is how far their hands are in front of them, so nobody comes through the glass.
 */
export function crowd({ windows, doors }: CarriageInfo, carriages: number, rows: number, reach: number, random: () => number = Math.random): Passenger[] {
  const all: Passenger[] = [];
  const some = (low: number, high: number) => low + (high - low) * random();
  for (let carriage = 0; carriage < carriages; carriage++) {
    for (const [from, to] of [...windows, ...doors]) {
      const abreast = Math.round((to - from) / 0.52);
      for (let row = 0; row < rows; row++) for (let i = 0; i < abreast; i++) {
        const scale = some(0.94, 1.02);
        // Those behind look over the shoulders of those in front, and some have climbed on whatever lies there.
        const y = FLOOR + (row === 0 ? 0 : row * some(0.03, 0.12) + (random() < 0.2 ? 0.16 : 0));
        const along = from + ((i + 0.5 + (row % 2) * 0.42) / abreast) * (to - from) + some(-0.05, 0.05);
        all.push({ carriage, x: PANE - reach * scale - row * ROWS - (row > 0 ? some(0, 0.12) : 0), y, along, scale, faces: 'side', row });
      }
    }
  }
  for (const x of [-0.84, 0, 0.84]) for (let row = 0; row < Math.min(2, rows); row++) {
    const scale = some(0.94, 1.02);
    all.push({ carriage: carriages - 1, x: x * (row === 0 ? 1 : 0.62) + some(-0.04, 0.04), y: FLOOR + row * 0.1, along: REAR_PANE + reach * scale + row * ROWS, scale, faces: 'rear', row });
  }
  return all;
}

const INSIDE: Record<string, MaterialSpec> = { interior: { color: 0xbdb49a, roughness: 0.75, grime: 0.8 } };
/** The colour of its lamps, and how bright it is in there. */
const LAMPS = new THREE.Color(1, 0.88, 0.66);
const BRIGHT = 2.1;
/** The light of the station that falls on it from outside. */
const AROUND = new THREE.Color(0.135, 0.158, 0.158);
/** For players who can't bear flashing the windows are not much brighter than the walls between them. */
const GENTLE = 0.3;

const BODY_PARS = /* glsl */ `
  varying vec3 vAlong;
  varying vec3 vFace;
  uniform sampler2D uNoise;
  uniform vec3 uLamps, uAround;
  uniform vec2 uLight;
  uniform float uGrime, uGore;
  uniform vec4 uLevels;
`;

/** The lamp that stands for this very train lights up zombies, never the train itself. It is the only one that reaches so far. */
const NEIGHBOURS = fewerLights(THREE.ShaderChunk.lights_fragment_begin, 2, 3)
  .replace(/(getPointLightInfo\([^;]+;)/, '$1\n    directLight.color *= step( pointLight.distance, 16.0 );');

/** The body of a carriage is lit by light that was worked out in Blender, from its own lamps and from the station. */
function carriageMaterial(grime: number, inside: boolean, uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uGrime: { value: grime } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAlong;\nvarying vec3 vFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = ( instanceMatrix * vec4( position, 1.0 ) ).xyz;\nvFace = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lightmap_pars_fragment>', `#include <lightmap_pars_fragment>\n${BODY_PARS}`)
      .replace('#include <map_fragment>', /* glsl */ `
        #include <map_fragment>
        vec3 face = abs( vFace );
        vec2 on = face.y > 0.6 ? vAlong.xz : face.x > face.z ? vAlong.zy : vAlong.xy;
        float broad = texture2D( uNoise, on * 0.067 + 0.4 ).r;
        float fine = texture2D( uNoise, on * 0.41 ).g;
        float streak = texture2D( uNoise, on * vec2( 0.21, 0.05 ) ).b;
        float stain = smoothstep( 0.42, 0.95, broad * 0.6 + fine * 0.4 );
        stain = max( stain, smoothstep( 0.6, 0.98, streak ) * 0.9 );
        stain = max( stain, 1.0 - smoothstep( 0.0, 0.95, vAlong.y + fine * 0.5 - 0.1 ) );
        diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.30, 0.25, 0.18 ), stain * uGrime ) * ( 0.86 + 0.28 * fine );
        ${inside ? /* glsl */ `
        // Its walls are covered in blood.
        float blood = smoothstep( 0.56, 0.68, texture2D( uNoise, on * 0.33 + 0.7 ).r * 0.6 + streak * 0.4 ) * uGore;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.085, 0.004, 0.003 ), blood * 0.9 );` : ''}`)
      .replace('#include <lights_fragment_begin>', NEIGHBOURS)
      .replace('#include <lights_fragment_maps>', /* glsl */ `
        vec2 stored = texture2D( lightMap, vLightMapUv ).rg;
        vec2 light = stored * stored * uLight;
        irradiance = ( light.x * uLamps + light.y * uAround * uLevels.x ) * PI;
        #if defined( USE_ENVMAP ) && ! defined( SIMPLE )
          radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * light.y * 0.5 * uLevels.x;
        #endif`);
  };
  material.customProgramCacheKey = () => `express-${inside}`;
  return hasSimpleVersion(material);
}

/**
 * Those who are locked up in it. They never leave the train, so all they need is one shape with two more poses: an arm
 * raised to strike the window, and hands that slide down it. The graphics card moves them.
 */
function crowdMaterial(skin: THREE.Texture, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uSkin: { value: skin } },
    vertexShader: /* glsl */ `
      attribute vec3 raised, sliding, raisedNormal, slidingNormal;
      // Its own beginning, its pace, how much it strikes rather than slides, and how far it stands from the window.
      attribute vec4 own;
      uniform float uOwnTime;
      varying vec2 vUv;
      varying vec3 vNormal2, vPlace;
      varying vec2 vRow;
      varying vec3 vWears;
      void main() {
        float t = uOwnTime * own.y + own.x * 9.0;
        // The arm goes up slowly, and comes down on the glass at once.
        float beat = fract( t );
        float up = smoothstep( 0.0, 0.5, beat ) * ( 1.0 - smoothstep( 0.60, 0.70, beat ) ) * mix( 0.2, 1.0, own.z );
        float down = ( 0.5 - 0.5 * cos( t * 2.3 + own.x * 5.0 ) ) * ( 1.0 - up ) * mix( 1.0, 0.25, own.z );
        vec3 at = position + raised * up + sliding * down;
        vec3 facing = normalize( normal + raisedNormal * up + slidingNormal * down );
        // Whoever is behind pushes. Nobody gets closer to the window than their hands.
        float high = smoothstep( 0.7, 1.5, at.y );
        at.z -= ( 0.03 + 0.05 * own.w ) * ( 0.5 + 0.5 * sin( t * 3.1 + own.x * 30.0 ) ) * high;
        at.x += ( sin( uOwnTime * 7.3 + own.x * 40.0 ) * 0.018 + sin( t * 2.0 ) * 0.022 ) * high;
        // The head shakes.
        at.x += sin( uOwnTime * 13.0 + own.x * 70.0 ) * 0.010 * smoothstep( 1.45, 1.62, at.y ) * step( abs( at.x ), 0.17 );
        vec4 place = modelMatrix * instanceMatrix * vec4( at, 1.0 );
        vPlace = place.xyz;
        vNormal2 = mat3( instanceMatrix ) * facing;
        vRow = vec2( own.w, at.y );
        vUv = uv;
        // No two of them wear the same colour, and none of it is clean. Heads and hands stay as they are.
        vec3 cloth = mix( vec3( 0.36, 0.26, 0.17 ), vec3( 0.13, 0.20, 0.28 ), fract( own.x * 7.0 ) ) * ( 0.45 + 0.9 * fract( own.x * 23.0 ) );
        vWears = mix( cloth, vec3( 0.78, 0.66, 0.52 ), smoothstep( 1.40, 1.50, position.y ) );
        gl_Position = projectionMatrix * viewMatrix * place;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSkin;
      uniform vec3 uLamps, uAround;
      uniform vec4 uLevels;
      uniform vec3 uFogColour;
      varying vec2 vUv;
      varying vec3 vNormal2, vPlace;
      varying vec2 vRow;
      varying vec3 vWears;
      void main() {
        vec3 skin = texture2D( uSkin, vUv ).rgb * vWears;
        vec3 n = normalize( vNormal2 ) * ( gl_FrontFacing ? 1.0 : -1.0 );
        vec3 eye = normalize( cameraPosition - vPlace );
        // Two rows of lamps above them, bright walls around them, and the station outside.
        float above = pow( 0.5 + 0.5 * n.y, 1.5 );
        float side = 0.5 + 0.5 * dot( n, eye );
        // The deeper in the crowd, the darker.
        float open = mix( 0.12, 1.0, smoothstep( 0.55, 1.55, vRow.y ) ) * ( 1.0 - 0.16 * vRow.x );
        vec3 light = uLamps * ( 0.58 * above + 0.2 * side ) * open + uAround * uLevels.x * side;
        // Wet skin shines at the edges.
        float edge = pow( 1.0 - max( 0.0, dot( n, eye ) ), 3.0 );
        vec3 colour = skin * light + uLamps * edge * above * open * 0.07;
        float far = length( cameraPosition - vPlace ) * 0.037;
        gl_FragColor = vec4( mix( uFogColour, colour, exp( - far * far ) ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
  });
}

/** Four metres of dirty window: bloody hands, and where they have slid down. */
function pawed(random: () => number = Math.random): THREE.Texture {
  const [wide, high] = [1024, 768];
  const canvas = new OffscreenCanvas(wide, high);
  const ctx = canvas.getContext('2d')!;
  const metre = wide / 4;
  const some = (low: number, up: number) => low + (up - low) * random();
  const hand = (x: number, y: number, turn: number, much: number, slides: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(turn);
    ctx.fillStyle = `rgba(${some(38, 70) | 0},${some(3, 7) | 0},${some(2, 6) | 0},${much})`;
    const s = metre * some(0.9, 1.1);
    const dab = (px: number, py: number, w: number, h: number, a = 0) => {
      ctx.beginPath();
      ctx.ellipse(px * s, py * s, w * s, h * s, a, 0, Math.PI * 2);
      ctx.fill();
    };
    dab(0, 0, 0.042, 0.046);
    for (const [px, py, a, l] of [[-0.034, -0.088, -0.16, 0.036], [-0.012, -0.102, -0.05, 0.041], [0.012, -0.1, 0.06, 0.039], [0.034, -0.084, 0.2, 0.031], [-0.064, -0.018, -0.95, 0.032]] as const) dab(px, py, 0.0105, l, a);
    ctx.restore();
    if (slides <= 0) return;
    for (const off of [-0.034, -0.012, 0.012, 0.034, 0]) {
      const fade = ctx.createLinearGradient(0, y, 0, y + slides * metre);
      fade.addColorStop(0, `rgba(70,5,4,${much * 0.75})`);
      fade.addColorStop(1, 'rgba(60,4,3,0)');
      ctx.fillStyle = fade;
      ctx.fillRect(x + off * metre - 2.5, y - (off === 0 ? 0 : 0.06 * metre), off === 0 ? some(12, 20) : some(3, 5), slides * metre * some(0.7, 1));
    }
  };
  // Grease and breath.
  for (let i = 0; i < 90; i++) {
    const [x, y, r] = [random() * wide, random() * high, some(18, 90)];
    const fog = ctx.createRadialGradient(x, y, 0, x, y, r);
    fog.addColorStop(0, `rgba(150,146,128,${some(0.02, 0.075)})`);
    fog.addColorStop(1, 'rgba(150,146,128,0)');
    ctx.fillStyle = fog;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // The window is between a third and two thirds of the way up.
  for (let i = 0; i < 24; i++) hand(random() * wide, high * some(0.36, 0.66), some(-0.5, 0.5), some(0.35, 0.85), random() < 0.45 ? some(0.15, 0.5) : 0);
  for (let i = 0; i < 12; i++) {
    const [x, y] = [random() * wide, high * some(0.34, 0.7)];
    for (let k = 0; k < 14; k++) {
      ctx.fillStyle = `rgba(56,4,3,${some(0.3, 0.8)})`;
      ctx.beginPath();
      ctx.arc(x + some(-34, 34), y + some(-26, 26), some(0.8, 4.2), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  texture.flipY = false;
  texture.wrapS = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function glassMaterial(uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { ...uniforms, uPawed: { value: pawed() } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPlace, vFacing;
      void main() {
        vec4 place = modelMatrix * instanceMatrix * vec4( position, 1.0 );
        vPlace = place.xyz;
        vFacing = normal;
        vUv = vec2( uv.x * 4.0 + instanceMatrix[ 3 ].z * 0.37, uv.y );
        gl_Position = projectionMatrix * viewMatrix * place;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPawed;
      uniform vec3 uLamps, uFogColour;
      uniform float uGore;
      varying vec2 vUv;
      varying vec3 vPlace, vFacing;
      void main() {
        vec4 dirt = texture2D( uPawed, vUv );
        // Without blood only the grease is left.
        float red = smoothstep( 0.05, 0.25, dirt.r - dirt.g );
        dirt.a *= 1.0 - red * ( 1.0 - uGore );
        float edge = pow( 1.0 - abs( dot( normalize( vFacing ), normalize( cameraPosition - vPlace ) ) ), 4.0 );
        vec3 colour = dirt.rgb * uLamps * 0.32 + vec3( 0.03, 0.035, 0.036 ) * edge;
        float far = length( cameraPosition - vPlace ) * 0.037;
        gl_FragColor = vec4( mix( uFogColour, colour, exp( - far * far ) ), clamp( dirt.a + 0.05 + edge * 0.3, 0.0, 0.92 ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** The two red lamps at its end, and their glow. */
function tailLamps(uniforms: Record<string, THREE.IUniform>): THREE.InstancedMesh {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      varying float vFar;
      void main() {
        vAt = position.xy;
        vec4 middle = viewMatrix * modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        vFar = length( middle.xyz );
        // A little towards you, or the wall of the carriage would cut through the glow.
        gl_Position = projectionMatrix * ( middle * vec4( vec3( 1.0 - 0.25 / vFar ), 1.0 ) + vec4( position.xy, 0.0, 0.0 ) );
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying float vFar;
      void main() {
        float out2 = length( vAt );
        float lamp = smoothstep( 0.125, 0.10, out2 ) * 5.0;
        float glow = 0.34 * exp( - out2 * out2 * 15.0 ) * smoothstep( 0.7, 0.35, out2 );
        gl_FragColor = vec4( vec3( 1.0, 0.045, 0.02 ) * ( lamp + glow ) * exp( - vFar * vFar * 0.0005 ), 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const lamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 1.6), material, 2);
  const rear = (EXPRESS.carriages - 1) * EXPRESS.long + EXPRESS.long - 0.6;
  [-0.98, 0.98].forEach((x, i) => lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.62, rear + 0.06)));
  lamps.renderOrder = 3;
  return lamps;
}

/** The train on the free track: brightly lit, and full of zombies that can't get out. */
export class ExpressView {
  readonly group = new THREE.Group();
  /** How many of each crowd are in the first carriage, in the first two, and so on. */
  private readonly aboard: { readonly mesh: THREE.InstancedMesh; readonly upTo: readonly number[] }[] = [];
  private readonly whole: THREE.InstancedMesh[] = [];
  private readonly tubes = new THREE.MeshBasicMaterial();
  private readonly uniforms = {
    ...shared,
    uLamps: { value: LAMPS.clone() },
    uAround: { value: AROUND },
    uLight: { value: new THREE.Vector2(1, 1) },
    uOwnTime: { value: 0 },
    uFogColour: { value: new THREE.Color() },
  };
  private time = 0;

  private constructor(fog: THREE.Color) {
    this.uniforms.uFogColour.value.copy(fog);
    this.group.visible = false;
  }

  /** `skins` are the pictures that the zombies of these names wear already. `rows` of them push against the windows. */
  static async load(assets: Assets, skins: Readonly<Record<string, THREE.Texture>>, rows: number, fog: THREE.Color): Promise<ExpressView> {
    const [gltf, info, scales, light] = await Promise.all([
      assets.model('express/express.glb'),
      assets.json<CarriageInfo>('express/express.json'),
      assets.json<{ light: [number, number] }>('express/lightmaps.json'),
      loadLightMap(['express/light_inside.webp', 'express/light_outside.webp']),
    ]);
    const view = new ExpressView(fog);
    view.uniforms.uLight.value.set(...scales.light);
    const crowds: THREE.Mesh[] = [];
    const parts: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => o instanceof THREE.Mesh && (o.name.startsWith('crowd_') ? crowds : parts).push(o));
    await Promise.all(parts.map(async (part) => view.addPart(part, light, assets)));
    view.addCrowd(crowds, crowd(info, EXPRESS.carriages, rows, Math.max(...crowds.map(({ geometry }) => reachOf(geometry)))), skins);
    const lamps = tailLamps(view.uniforms);
    view.whole.push(lamps);
    view.group.add(lamps);
    for (const mesh of [...view.whole, ...view.aboard.map((one) => one.mesh)]) {
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
    }
    view.group.position.x = TRACK.free;
    view.shine(false);
    return view;
  }

  private async addPart({ geometry, material, name }: THREE.Mesh, light: THREE.Texture, { textures }: Assets): Promise<void> {
    const surface = name === 'panes' ? 'glass' : (material as THREE.Material).name;
    let wears: THREE.Material;
    if (surface === 'glass') wears = glassMaterial(this.uniforms);
    else if (surface.startsWith('tube')) wears = this.tubes;
    else {
      const spec = SURFACES[surface] ?? INSIDE[surface];
      if (!spec) throw new Error(`The train has an unknown surface called ${surface}`);
      const made = carriageMaterial(spec.grime ?? 0.5, surface === 'interior', this.uniforms);
      made.lightMap = light;
      await dress(made, spec, textures);
      wears = made;
    }
    const mesh = new THREE.InstancedMesh(geometry, wears, EXPRESS.carriages);
    for (let i = 0; i < EXPRESS.carriages; i++) mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, rearOf(i)));
    if (surface === 'glass') mesh.renderOrder = 1;
    this.whole.push(mesh);
    this.group.add(mesh);
  }

  private addCrowd(shapes: readonly THREE.Mesh[], everyone: readonly Passenger[], skins: Readonly<Record<string, THREE.Texture>>): void {
    const materials = new Map<string, THREE.ShaderMaterial>();
    const matrix = new THREE.Matrix4();
    shapes.forEach(({ geometry, name }, which) => {
      const kind = name.split('_')[1]!;
      const skin = skins[kind];
      if (!skin) throw new Error(`Nobody of the kind ${kind} can be on the train`);
      if (!materials.has(kind)) materials.set(kind, crowdMaterial(skin, this.uniforms));
      const mine = everyone.filter((_, i) => i % shapes.length === which);
      const own = new Float32Array(mine.length * 4);
      const shape = posed(geometry);
      const mesh = new THREE.InstancedMesh(shape, materials.get(kind)!, mine.length);
      mine.forEach((one, i) => {
        const turn = new THREE.Quaternion().setFromAxisAngle(UP, one.faces === 'side' ? Math.PI / 2 : 0);
        mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(one.x, one.y, rearOf(one.carriage) - one.along), turn, new THREE.Vector3().setScalar(one.scale)));
        own.set([Math.random(), 0.75 + Math.random() * 0.75, Math.random() < 0.62 ? 1 : 0, one.row], i * 4);
      });
      shape.setAttribute('own', new THREE.InstancedBufferAttribute(own, 4));
      const upTo = Array.from({ length: EXPRESS.carriages + 1 }, (_, n) => mine.filter(({ carriage }) => carriage < n).length);
      this.aboard.push({ mesh, upTo });
      this.group.add(mesh);
    });
  }

  /** How bright it is in there. */
  private shine(gentle: boolean): void {
    this.uniforms.uLamps.value.copy(LAMPS).multiplyScalar(BRIGHT * (gentle ? GENTLE : 1));
    this.tubes.color.copy(LAMPS).multiplyScalar(gentle ? 1.4 : 7);
  }

  /** `nose` is where its front is along the track, or null if it isn't there. `from` is your own place. */
  update(own: number, nose: number | null, from: number, gentle: boolean): void {
    // Until its first carriage has come past you there is nothing to see.
    this.group.visible = nose !== null && nose < from;
    if (nose === null || !this.group.visible) return;
    this.time += own;
    this.shine(gentle);
    this.uniforms.uOwnTime.value = this.time;
    const { position, rotation } = this.group;
    position.set(TRACK.free + Math.sin(this.time * 17) * 0.006, RIDES + Math.sin(this.time * 41) * 0.004, nose);
    rotation.z = Math.sin(this.time * 9.7) * 0.0035;
    // Carriages that are still behind you need not be drawn.
    const seen = Math.min(EXPRESS.carriages, Math.ceil((from - nose) / EXPRESS.long));
    for (const mesh of this.whole) if (mesh.instanceMatrix.count === EXPRESS.carriages) mesh.count = seen;
    for (const { mesh, upTo } of this.aboard) mesh.count = upTo[seen]!;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
/** Where the rear end of a carriage is, behind the front of the train. */
const rearOf = (carriage: number) => carriage * EXPRESS.long + EXPRESS.long - 0.6;

/** How far someone reaches out in front, in any pose. */
function reachOf({ attributes, morphAttributes }: THREE.BufferGeometry): number {
  const at = attributes.position!;
  let far = 0;
  for (const by of [null, ...(morphAttributes.position ?? [])]) for (let i = 0; i < at.count; i++) far = Math.max(far, at.getZ(i) + (by?.getZ(i) ?? 0));
  return far;
}

/** The same shape, with its two other poses as ordinary data. */
function posed(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const shape = new THREE.BufferGeometry();
  shape.setIndex(geometry.index);
  for (const name of ['position', 'normal', 'uv']) shape.setAttribute(name, geometry.attributes[name]!);
  const [places, normals] = [geometry.morphAttributes.position!, geometry.morphAttributes.normal!];
  ['raised', 'sliding'].forEach((name, i) => {
    shape.setAttribute(name, places[i]!);
    shape.setAttribute(`${name}Normal`, normals[i]!);
  });
  return shape;
}
