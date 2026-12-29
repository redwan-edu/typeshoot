import * as THREE from 'three';
import { SHOT_PARS, shineAlongShot, shotLight } from '../effects/shots';
import { shared } from '../world/shared';
import { PROBE_VALUES } from '../world/lightProbes';
import { fewerLights, hasSimpleVersion } from '../world/simple';

export interface ZombieTextures {
  colour: THREE.Texture;
  /** Red and green: surface direction. Blue: how solid the cloth or hair is. */
  normal: THREE.Texture;
  /** Red: contact shading. Green: roughness. Blue: how much light passes through the skin. */
  surface: THREE.Texture;
}

/** Places on the resting body that the material treats differently. */
export interface ZombieShape {
  /** Kept clear of extra blood, for the word. */
  readonly foreheads: readonly THREE.Vector3[];
  /** A part that shines by itself. */
  readonly glow: { readonly at: THREE.Vector3; readonly radius: number; readonly colour: THREE.Color } | null;
}

/** Values that differ from zombie to zombie. */
export interface ZombieLook {
  /** Light around this zombie, filled in by LightProbes. */
  uProbe: { value: THREE.Vector3[] };
  uProbeHeights: { value: THREE.Vector2 };
  /** Moves the dirt and blood, so two zombies in the same clothes still differ. */
  uSeed: { value: number };
  /** Burn marks: place on the resting body, and seconds since the hit. */
  uBurns: { value: THREE.Vector4[] };
  /** Width of each burn mark in metres. */
  uBurnSizes: { value: number[] };
  uBurnCount: { value: number };
  /** Strength of the glowing part: 1 is normal. */
  uGlow: { value: number };
  /** Frozen: 0 is not at all, 1 is white with frost. */
  uFrost: { value: number };
  /** The word that burns out across the skull: seconds since it began, and on which head. Negative is nothing. */
  uFlash: { value: THREE.Vector2 };
  /** Drenched in fresh blood, its own and that of others. 0 is not at all. */
  uSoaked: { value: number };
  /** What eats a hole into it after death: the middle of that place on the resting body, and its size in metres. */
  uEat: { value: THREE.Vector4 };
  /** How far that has come, 0 to 1. */
  uEaten: { value: number };
  /** Light that breaks out through cracks around the same place, 0 to 1. Without it the hole is made by acid. */
  uCracks: { value: number };
  /** Turned to ash: 0 is not at all, 1 is gone. It starts at `uAshFrom`, on the resting body. */
  uAsh: { value: number };
  uAshFrom: { value: THREE.Vector3 };
}

/** Takes away everything that happened to the last zombie that had this body. */
export function freshLook(look: ZombieLook, seed: number): void {
  look.uSeed.value = seed;
  look.uBurnCount.value = look.uFrost.value = look.uEaten.value = look.uCracks.value = look.uAsh.value = look.uSoaked.value = 0;
  look.uFlash.value.set(-1, 0);
}

/** Most burn marks on one zombie. The oldest makes room for the newest. */
export const BURNS = 14;

const VERTEX_PARS = /* glsl */ `
  #include <common>
  varying vec3 vRest;
  varying float vHeight;
`;

const REST = /* glsl */ `
  #include <begin_vertex>
  vRest = position;
`;

const PARS = /* glsl */ `
  #include <common>
  uniform vec3 uProbe[ ${PROBE_VALUES} ];
  uniform vec2 uProbeHeights;
  uniform float uSeed;
  uniform vec4 uBurns[ BURNS ];
  uniform float uBurnSizes[ BURNS ];
  uniform int uBurnCount;
  uniform float uGlow;
  uniform float uFrost;
  uniform vec4 uGlowAt;
  uniform vec3 uGlowColour;
  uniform vec3 uForeheads[ FOREHEADS ];
  uniform sampler2D uNoise;
  ${SHOT_PARS}
  varying vec3 vRest;
  varying float vHeight;
  uniform float uGore;
  uniform vec2 uFlash;
  uniform vec4 uEat;
  uniform float uEaten;
  uniform float uSoaked;
  uniform float uCracks;
  uniform float uAsh;
  uniform vec3 uAshFrom;
  float inside = 0.0;
  float solid = 1.0;
  float thinness = 0.0;
  float gore = 0.0;
  float char = 0.0;
  float frost = 0.0;
  float slime = 0.0;
  float ashen = 0.0;
  vec3 heat = vec3( 0.0 );

  // What lies under the skin: muscle and some fat.
  vec3 flesh( vec3 p ) {
    vec2 at = vec2( p.x, p.z + p.y );
    float fibres = texture2D( uNoise, at * vec2( 6.0, 8.0 ) ).r;
    float fine = texture2D( uNoise, at * 27.0 ).g;
    vec3 c = mix( vec3( 0.07, 0.005, 0.004 ), vec3( 0.21, 0.022, 0.015 ), smoothstep( 0.3, 0.7, fibres * 0.6 + fine * 0.4 ) );
    return mix( c, vec3( 0.28, 0.16, 0.08 ), smoothstep( 0.60, 0.72, texture2D( uNoise, at * 11.0 + 0.3 ).b ) * 0.4 );
  }

  // Glowing iron: white, yellow, orange, dull red, then nothing.
  vec3 glowing( float t ) {
    return vec3( smoothstep( 0.04, 0.55, t ), smoothstep( 0.22, 1.0, t ) * 0.72, smoothstep( 0.55, 1.15, t ) * 0.55 ) * t * t * 9.0;
  }

  // Light from six directions, blended by which way the surface faces.
  vec3 probeLayer( int base, vec3 n ) {
    vec3 part = n * n;
    return part.x * ( n.x > 0.0 ? uProbe[ base ] : uProbe[ base + 1 ] )
      + part.y * ( n.y > 0.0 ? uProbe[ base + 2 ] : uProbe[ base + 3 ] )
      + part.z * ( n.z > 0.0 ? uProbe[ base + 4 ] : uProbe[ base + 5 ] );
  }
  vec3 probeLight( vec3 n ) {
    float up = clamp( ( vHeight - uProbeHeights.x ) / ( uProbeHeights.y - uProbeHeights.x ), 0.0, 1.2 );
    return mix( probeLayer( 0, n ), probeLayer( 6, n ), up );
  }
`;

/** Colour, rips, and extra dirt and blood that is different on every zombie. */
const COLOUR = /* glsl */ `
  float hole = -9.0;
  vec3 torn = ( vRest - uEat.xyz ) / uEat.w;
  if ( uEaten > 0.0 || uCracks > 0.0 ) {
    // Ragged at its edge. Above 0 there is nothing left.
    float bites = texture2D( uNoise, vRest.xy * 5.1 + vRest.z * 3.7 ).r * 0.65 + texture2D( uNoise, vRest.yx * 16.0 + vRest.z * 9.0 ).g * 0.35;
    hole = uEaten * 1.45 - length( torn ) - ( bites - 0.5 ) * 1.1;
    if ( uEaten == 0.0 ) hole = -9.0;
    if ( hole > 0.0 ) discard;
    // The body is hollow. Through the hole you see its inside.
    inside = gl_FrontFacing ? 0.0 : step( length( torn ), 2.4 ) * step( 0.001, uEaten );
  }
  float ashes = -9.0;
  if ( uAsh > 0.0 ) {
    float flakes = texture2D( uNoise, vRest.xy * 2.3 + vRest.z * 1.9 ).r * 0.7 + texture2D( uNoise, vRest.yx * 9.0 + vRest.z * 7.0 ).g * 0.3;
    ashes = uAsh * 2.5 - distance( vRest, uAshFrom ) * 0.62 - flakes * 0.95 - 0.12;
    if ( ashes > 0.0 ) discard;
    ashen = smoothstep( -0.62, -0.16, ashes );
  }
  #include <map_fragment>
  solid = texture2D( normalMap, vNormalMapUv ).b;
  float edge = max( inside, clamp( ( solid - vColor.a ) / max( fwidth( solid ), 0.004 ) + 0.5, 0.0, 1.0 ) );
  if ( edge <= 0.0 ) discard;
  diffuseColor.a = edge;
  vec4 surfaceMap = texture2D( roughnessMap, vRoughnessMapUv );
  thinness = surfaceMap.b;
  diffuseColor.rgb *= vColor.rgb;
  if ( uGore < 0.5 ) {
    // The painted blood and raw flesh become old dirt.
    float red = smoothstep( 0.4, 0.68, 1.0 - max( diffuseColor.g, diffuseColor.b ) / max( diffuseColor.r, 0.002 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.92, 0.84, 0.70 ) * ( 0.012 + dot( diffuseColor.rgb, vec3( 0.42, 0.45, 0.2 ) ) ), red );
  }
  vec2 around = vec2( vRest.x + vRest.z * 0.6, vRest.y ) + vec2( uSeed * 0.37, uSeed * 0.61 );
  float patches = texture2D( uNoise, around * 0.55 ).r;
  float drips = texture2D( uNoise, around * vec2( 2.6, 0.45 ) ).g;
  float specks = texture2D( uNoise, around * 3.1 ).b;
  // Keeps the forehead clear for the word.
  float brow = 0.0;
  for ( int i = 0; i < FOREHEADS; i ++ ) brow = max( brow, smoothstep( 1.5, 0.9, length( ( vRest - uForeheads[ i ] ) / vec3( 0.055, 0.036, 0.06 ) ) ) );
  gore = smoothstep( 0.68, 0.80, patches * 0.62 + drips * 0.38 ) * smoothstep( 0.30, 0.6, specks ) * ( 1.0 - brow ) * uGore;
  float filth = smoothstep( 0.35, 0.75, texture2D( uNoise, around * 0.31 + 0.4 ).b );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.62, 0.55, 0.42 ), filth * 0.55 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.026, 0.006, 0.004 ), gore * 0.8 );
  if ( uSoaked > 0.0 ) {
    float soaked = uGore * smoothstep( 0.80 - 0.62 * uSoaked, 0.92 - 0.56 * uSoaked, patches * 0.45 + specks * 0.35 + drips * 0.2 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.085, 0.0032, 0.0025 ) * ( 0.5 + 0.9 * drips ), soaked * 0.88 );
    gore = max( gore, soaked * 1.3 );
  }
  float bled = 0.0;
  for ( int i = 0; i < BURNS; i ++ ) {
    if ( i >= uBurnCount ) break;
    float size = uBurnSizes[ i ];
    float away = distance( vRest, uBurns[ i ].xyz ) / size;
    if ( away > 2.6 ) continue;
    float ragged = away + ( texture2D( uNoise, vRest.xy * 9.0 + uBurns[ i ].xy * 3.0 ).r - 0.5 ) * 0.9;
    float age = uBurns[ i ].w;
    float pit = smoothstep( 1.25, 0.75, ragged ) + 0.6 * smoothstep( 2.3, 0.9, ragged );
    char = max( char, pit );
    // Old from the start: made by a bullet. It is wet with blood instead of burned.
    bled = max( bled, pit * step( 29.5, age ) * uGore );
    // The edge keeps glowing longest, as in burning paper.
    float rim = exp( - pow( ( ragged - 0.85 ) * 3.0, 2.0 ) );
    heat += glowing( 1.15 * exp( - age * 2.1 ) * smoothstep( 1.15, 0.2, ragged ) + 0.62 * rim * exp( - age * 0.75 ) );
  }
  char = min( char, 1.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.006, 0.005, 0.005 ), vec3( 0.075, 0.003, 0.002 ), min( bled, 1.0 ) ), char );
  if ( inside > 0.5 ) {
    diffuseColor.rgb = flesh( vRest );
    gore = char = 0.0;
    heat = vec3( 0.0 );
    thinness = 0.35;
  }
  if ( uCracks == 0.0 && hole > -1.0 ) {
    // Acid: the skin turns to slime, runs, and boils away at the edge of the hole.
    float boil = texture2D( uNoise, vRest.xy * 13.0 + vec2( 0.0, uEaten * 1.7 ) ).g;
    slime = smoothstep( -0.75, -0.12, hole + ( boil - 0.5 ) * 0.4 );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( flesh( vRest ) * vec3( 0.75, 1.0, 0.45 ), vec3( 0.075, 0.105, 0.014 ), 0.35 + 0.4 * boil ), slime * ( 1.0 - 0.6 * inside ) );
    heat += vec3( 0.16, 0.30, 0.02 ) * smoothstep( -0.16, -0.02, hole ) * smoothstep( 0.45, 0.7, boil ) * smoothstep( 1.0, 0.6, uEaten );
  } else if ( uCracks > 0.0 ) {
    // Light finds its way out along the seams of the skull, and leaves them black.
    float seam = abs( texture2D( uNoise, vRest.xy * 2.1 + vRest.z * 1.3 + 0.17 ).r - 0.5 );
    seam = min( seam, abs( texture2D( uNoise, vRest.yx * 3.7 + vRest.z * 2.0 ).g - 0.5 ) * 1.25 );
    float near = smoothstep( 1.75, 0.75, length( torn ) );
    float open = smoothstep( 0.012 + 0.075 * uCracks, 0.0, seam ) * near;
    float rim = smoothstep( -0.30, -0.02, hole );
    char = max( char, max( smoothstep( 0.10, 0.0, seam ) * near * smoothstep( 0.2, 0.9, uCracks ) * 0.8, smoothstep( -0.9, -0.1, hole ) ) );
    diffuseColor.rgb *= 1.0 - 0.9 * char;
    float cools = 1.0 - uEaten;
    heat += vec3( 1.0, 0.82, 0.58 ) * ( open * uCracks * uCracks * 26.0 + near * uCracks * uCracks * 0.7 ) * cools + glowing( rim * ( 0.35 + 0.9 * cools ) );
  }
  if ( ashen > 0.0 ) {
    // First black like burned paper, then grey, with a thin line of embers where it falls apart.
    float grain = texture2D( uNoise, vRest.xy * 21.0 + vRest.z * 11.0 ).b;
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( 0.012 ), vec3( 0.20, 0.195, 0.185 ) * ( 0.45 + 0.9 * grain ), smoothstep( 0.35, 1.0, ashen ) ), smoothstep( 0.0, 0.4, ashen ) );
    heat = heat * ( 1.0 - ashen ) + glowing( 0.62 * exp( - pow( ( ashes + 0.035 ) * 27.0, 2.0 ) ) + 0.34 * smoothstep( 0.66, 0.8, grain ) * smoothstep( -0.3, -0.08, ashes ) );
    gore *= 1.0 - ashen;
    thinness *= 1.0 - ashen;
  }
  if ( uFlash.x >= 0.0 ) {
    // The word flares up and burns away from left to right, and lights the skin around it.
    vec3 off = vRest - uForeheads[ int( uFlash.y ) ];
    float band = exp( - pow( off.y / 0.026, 2.0 ) ) * exp( - pow( off.x / 0.085, 4.0 ) ) * smoothstep( -0.07, 0.0, off.z );
    float front = ( off.x + 0.095 ) / 0.19 - uFlash.x * 4.2;
    float line = exp( - pow( front * 6.5, 2.0 ) ) + 0.2 * smoothstep( 0.0, -0.2, front ) * exp( - uFlash.x * 13.0 );
    float ragged = 0.35 + 1.3 * texture2D( uNoise, vRest.xy * 17.0 ).g;
    heat += vec3( 1.0, 0.40, 0.12 ) * ( band * line * ragged * 11.0 + 0.2 * exp( - dot( off, off ) / 0.0072 ) * exp( - uFlash.x * 12.0 ) );
    char = max( char, band * smoothstep( 0.02, -0.2, front ) * 0.75 * ragged );
    diffuseColor.rgb *= 1.0 - 0.8 * band * smoothstep( 0.02, -0.2, front );
  }
  // Frost grows in patches with fine crystals at their edge. What is underneath stays recognisable.
  float bright = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( bright ) * vec3( 0.62, 0.92, 1.18 ), 0.72 * uFrost );
  float crystals = texture2D( uNoise, vRest.xy * 8.0 + vRest.z ).g;
  float cover = texture2D( uNoise, around * 1.3 + 0.7 ).r * 0.7 + crystals * 0.3;
  frost = smoothstep( 0.44, 0.66, cover ) * ( 0.45 + 0.75 * crystals ) * uFrost;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.30, 0.45, 0.55 ) * ( 0.45 + 1.8 * bright ), min( frost, 1.0 ) * 0.75 );
`;

const NORMAL = /* glsl */ `
  #ifdef USE_NORMALMAP_TANGENTSPACE
    vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 );
    mapN.z = sqrt( max( 1.0 - dot( mapN.xy, mapN.xy ), 0.05 ) );
    mapN.xy *= normalScale;
    normal = normalize( tbn * mapN );
  #endif
  if ( slime > 0.0 || ashen > 0.0 ) {
    vec2 bumps = texture2D( uNoise, vRest.xy * 12.0 + vec2( vRest.z * 7.0, uEaten ) ).rg - 0.5;
    normal = normalize( normal + vec3( bumps * ( 1.5 * slime + 0.9 * ashen ), 0.0 ) );
  }
`;

const ROUGHNESS = /* glsl */ `
  float roughnessFactor = mix( mix( mix( surfaceMap.g, 0.3, gore * 0.7 ), 0.85, char ), 0.38, frost * 0.7 );
  roughnessFactor = mix( mix( roughnessFactor, 0.3, inside ), 0.14, slime );
  roughnessFactor = mix( roughnessFactor, 0.95, ashen );
`;

/**
 * Skin lets light in: the edge of a shadow turns soft and red, and thin parts such as ears glow a little
 * when a lamp is behind them.
 */
const SKIN_LIGHT = /* glsl */ `
  vec3 spread = vec3( 0.42, 0.14, 0.07 ) * thinness;
  float facing = dot( geometryNormal, directLight.direction );
  vec3 soft = clamp( ( facing + spread ) / ( ( 1.0 + spread ) * ( 1.0 + spread ) ), 0.0, 1.0 );
  float through = pow( clamp( dot( geometryViewDir, - normalize( directLight.direction + geometryNormal * 0.4 ) ), 0.0, 1.0 ), 3.0 ) * thinness;
  vec3 skinIrradiance = directLight.color * ( soft + vec3( 0.55, 0.10, 0.04 ) * through );
  reflectedLight.directDiffuse += skinIrradiance * diffuseBRDF * ( 1.0 - F );
`;

/** The red lamp and the train are already in the light grid, so their live copies only add shine. */
const LIGHTS = fewerLights(shineAlongShot(THREE.ShaderChunk.lights_fragment_begin), 3, 99)
  // The torch is far stronger at arm's length than at the other end of the hall. Eyes adapt; so does this.
  .replace(/(getSpotLightInfo\([^;]+;)/, '$1\ndirectLight.color /= 1.0 + max( directLight.color.r, directLight.color.g ) * 0.30;')
  .replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', 'vec3 keepDiffuse = vec3( 0.0 );\n#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )')
  .replace(/(getPointLightInfo\([^;]+;)([\s\S]*?)(RE_Direct\([^;]+;)/, `$1$2
    #if UNROLLED_LOOP_INDEX > 2
      keepDiffuse = reflectedLight.directDiffuse;
      $3
      reflectedLight.directDiffuse = keepDiffuse;
    #else
      $3
    #endif`);

const MAPS = /* glsl */ `
  vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
  vec3 around6 = probeLight( normalize( worldNormal ) );
  // Bounced light also seeps through skin.
  around6 = mix( around6, probeLight( normalize( worldNormal * vec3( 0.6, 0.5, 0.6 ) + vec3( 0.0, 0.3, 0.0 ) ) ) * vec3( 1.10, 0.96, 0.92 ), thinness * 0.5 );
  irradiance = around6 * 1.3;  // Slightly brighter than the walls, so faces read in the dark.
  float reach = clamp( dot( around6, vec3( 0.333 ) ) * 1.6, 0.0, 1.0 );
  radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * reach;
`;

/** The part that shines by itself takes its pattern from the painted colour. */
const EMISSION = /* glsl */ `
  #include <emissivemap_fragment>
  totalEmissiveRadiance += heat;
  #ifdef GLOW
    totalEmissiveRadiance += diffuseColor.rgb * uGlowColour * uGlow * ( 1.0 - ashen ) * smoothstep( 1.0, 0.35, distance( vRest, uGlowAt.xyz ) / uGlowAt.w );
  #endif
`;

/** One material for the whole zombie: skin, cloth, hair and eyes share it. */
export function makeZombieMaterial(textures: ZombieTextures, probeHeights: readonly [number, number], { foreheads, glow }: ZombieShape): { material: THREE.MeshStandardMaterial; look: ZombieLook } {
  const look: ZombieLook = {
    uProbe: { value: Array.from({ length: PROBE_VALUES }, () => new THREE.Vector3()) },
    uProbeHeights: { value: new THREE.Vector2(...probeHeights) },
    uSeed: { value: 0 },
    uBurns: { value: Array.from({ length: BURNS }, () => new THREE.Vector4()) },
    uBurnSizes: { value: new Array<number>(BURNS).fill(0.03) },
    uBurnCount: { value: 0 },
    uGlow: { value: 1 },
    uFrost: { value: 0 },
    uFlash: { value: new THREE.Vector2(-1, 0) },
    uEat: { value: new THREE.Vector4(0, 0, 0, 1) },
    uEaten: { value: 0 },
    uSoaked: { value: 0 },
    uCracks: { value: 0 },
    uAsh: { value: 0 },
    uAshFrom: { value: new THREE.Vector3() },
  };
  const places = {
    uForeheads: { value: foreheads },
    uGlowAt: { value: new THREE.Vector4(...(glow?.at.toArray() ?? [0, 0, 0]), glow?.radius ?? 1) },
    uGlowColour: { value: glow?.colour ?? new THREE.Color(0) },
  };
  const material = new THREE.MeshStandardMaterial({
    map: textures.colour, normalMap: textures.normal, roughnessMap: textures.surface, aoMap: textures.surface,
    metalness: 0, vertexColors: true, side: THREE.DoubleSide, alphaToCoverage: true, dithering: true,
  });
  material.shadowSide = THREE.DoubleSide;
  material.defines = { ...material.defines, BURNS, FOREHEADS: foreheads.length, ...(glow && { GLOW: '' }) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, look, places, shotLight, { uNoise: shared.uNoise, uGore: shared.uGore });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_PARS)
      .replace('#include <begin_vertex>', REST)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHeight = ( modelMatrix * vec4( transformed, 1.0 ) ).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', PARS)
      .replace('#include <map_fragment>', COLOUR)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace(
        'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', SKIN_LIGHT))
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <lights_fragment_maps>', MAPS)
      .replace('#include <emissivemap_fragment>', EMISSION);
  };
  material.customProgramCacheKey = () => 'zombie';
  return { material: hasSimpleVersion(material), look };
}
