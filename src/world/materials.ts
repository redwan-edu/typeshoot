import * as THREE from 'three';
import { EXPRESS, TRACK } from '../config/tuning';
import { SHOT_PARS, shineAlongShot, shotLight } from '../effects/shots';
import { POOLS } from '../effects/pools';
import { shared } from './shared';
import { fewerLights, hasSimpleVersion } from './simple';

/** Colours of the four light groups, in the order they are stored in the baked light maps. */
export const LIGHT_COLOURS = {
  steady: new THREE.Color().setRGB(0.8, 0.95, 1.0),
  flicker: new THREE.Color().setRGB(0.72, 1.0, 0.9),
  train: new THREE.Color().setRGB(1.0, 0.62, 0.28),
  red: new THREE.Color().setRGB(2.6, 0.13, 0.06),
} as const;

type Surface = 'plain' | 'tiles' | 'floor' | 'water';

export interface MaterialSpec {
  /** File name in assets/textures, without the _diff, _nor or _arm ending. */
  texture?: string;
  /** A single picture used without surface detail. */
  picture?: string;
  color?: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  relief?: number;
  /** Brightens a texture that is too dark for the job. */
  gain?: number;
  surface?: Surface;
  /** How strongly dirt covers it, 0 to 1. */
  grime?: number;
}

/** What each named surface in station.glb is made of. */
export const SURFACES: Record<string, MaterialSpec> = {
  floor: { texture: 'worn_tile_floor', color: 0xb8b8b0, surface: 'floor', grime: 0.75 },
  water: { texture: 'worn_tile_floor', color: 0x0a0d0c, surface: 'water', grime: 0 },
  tiles: { texture: 'long_white_tiles', color: 0xc9c7b8, roughness: 0.75, surface: 'tiles', grime: 1 },
  plaster: { texture: 'cracked_concrete_wall', color: 0xa8a598, relief: 0.6, grime: 0.9 },
  concrete: { texture: 'concrete_wall_007', color: 0xa9a79c, grime: 0.8 },
  dark_concrete: { texture: 'concrete_wall_007', color: 0x55544e, grime: 0.8 },
  yellow: { texture: 'concrete_wall_007', color: 0xc08a1e, grime: 1 },
  rust: { texture: 'rusty_metal_02', color: 0x8d8078, metalness: 0.35, grime: 0.7 },
  enamel: { texture: 'blue_metal_plate', color: 0x6aa882, gain: 1.8, metalness: 0, roughness: 0.8, grime: 0.8 },
  steel: { texture: 'rusty_metal_02', color: 0x6f757a, metalness: 0.6, roughness: 0.75, grime: 0.5 },
  train: { texture: 'blue_metal_plate', color: 0xe6e4d8, gain: 2.6, metalness: 0, grime: 0.85 },
  train_dark: { texture: 'corrugated_iron_02', color: 0x2c2f31, metalness: 0.1, relief: 0.4, grime: 0.6 },
  seat: { texture: 'blue_metal_plate', color: 0xe8481c, gain: 2.4, metalness: 0, grime: 0.8 },
  wood: { texture: 'weathered_brown_planks', color: 0xb9aea2, grime: 0.6 },
  rubber: { color: 0x0c0c0c, roughness: 0.7, grime: 0.2 },
  paper: { color: 0x8f8a78, roughness: 0.95, grime: 1 },
  signs: { picture: 'signs', color: 0xffffff, roughness: 0.55, grime: 0.35 },
  prop_painted_wooden_bench: { texture: 'painted_wooden_bench', grime: 0.4 },
  prop_barrel_03: { texture: 'barrel_03', grime: 0.5 },
  prop_trashbag: { texture: 'trashbag', grime: 0.2 },
  prop_metal_trash_can: { texture: 'metal_trash_can', grime: 0.3 },
  prop_metal_trash_can_rust: { texture: 'metal_trash_can_rust', grime: 0.3 },
  prop_utility_box_01: { texture: 'utility_box_01', grime: 0.4 },
  prop_wooden_crate_01: { texture: 'wooden_crate_01', grime: 0.4 },
};

/**
 * The renderer's own lighting code, changed for scenery with pre-calculated light:
 * ceiling lamps only add shine here because their light is already baked in, and where a
 * moving object blocks a lamp, that lamp's share is taken away again. The torch (always
 * the first spot light) works normally, and so does the laser (always the first point light).
 */
const LIGHTS = fewerLights(shineAlongShot(THREE.ShaderChunk.lights_fragment_begin), 1, 1)
  // The lamp that stands for the passing train is for zombies only: see expressLight(). It is the only one that reaches so far.
  .replace(/(getPointLightInfo\([^;]+;)/, '$1\n    directLight.color *= step( pointLight.distance, 16.0 );')
  .replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', 'vec3 beamDiffuse = vec3( 0.0 );\n#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )')
  .replace(/(getPointLightInfo\([^;]+;[\s\S]*?RE_Direct\([^;]+;)/, `$1
    #if UNROLLED_LOOP_INDEX == 0
      beamDiffuse = reflectedLight.directDiffuse;
    #endif`)
  .replace(
    '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )',
    `reflectedLight.directDiffuse = beamDiffuse;
     float lampTotal = 0.0, lampLit = 0.0, lampShare = 0.0;
     vec3 keepDiffuse = vec3( 0.0 );
     #if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )`,
  )
  .replace(
    /(#if defined\( USE_SHADOWMAP \) && \( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS \)\s+spotLightShadow = )/,
    `lampShare = saturate( dot( geometryNormal, directLight.direction ) );
     #if UNROLLED_LOOP_INDEX > 0
       lampTotal += directLight.color.g * lampShare;
     #endif
     $1`,
  )
  .replace(
    /(spotLightShadow\.shadowRadius, vSpotLightCoord\[ i \] \) : 1\.0;\s+#endif\s+)(RE_Direct\([^;]+;)/,
    `$1#if UNROLLED_LOOP_INDEX > 0
       lampLit += directLight.color.g * lampShare;
       keepDiffuse = reflectedLight.directDiffuse;
       $2
       reflectedLight.directDiffuse = keepDiffuse;
     #else
       $2
     #endif`,
  );

const PARS = /* glsl */ `
  ${SHOT_PARS}
  uniform vec4 uLevels;
  uniform vec4 uLightScale;
  uniform float uTime;
  uniform float uGrime;
  uniform sampler2D uNoise;
  uniform sampler2D uPlaster;
  uniform sampler2D uReflection;
  uniform float uMirror;
  uniform mat4 uReflectionMatrix;
  varying vec3 vWorld;
  varying vec3 vWorldFace;
  uniform vec4 uSplash;
  #ifdef SURFACE_FLOOR
    uniform vec4 uPools[ POOLS ];
  #endif
  float puddle = 0.0;
  float blood = 0.0;
  float damp = 0.0;

  // Thin blood lets the surface show through, thick blood is nearly black.
  vec3 bloodied( vec3 under, float much ) {
    return mix( under, mix( under * vec3( 0.42, 0.03, 0.02 ) + vec3( 0.035, 0.001, 0.001 ), vec3( 0.060, 0.0022, 0.0018 ), much ), smoothstep( 0.0, 0.5, much ) );
  }

  // Blood from one burst: rays that all point away from it, and drops that are drawn out the same way.
  float splashed( vec2 off, float far, float reach, float facing, float lod ) {
    float out2 = length( off );
    vec2 way = off / max( out2, 0.02 );
    float ray = textureLod( uNoise, way * 0.47 + 0.17, lod ).r;
    float torn = textureLod( uNoise, way * ( 1.9 + 0.07 * out2 ), lod ).g;
    float drop = textureLod( uNoise, way * ( 1.55 + 0.42 * out2 ), lod ).b;
    // It does not arrive everywhere at once.
    float near = smoothstep( 5.6, 0.9, far ) * smoothstep( 0.02, 0.4, facing ) * smoothstep( 0.0, 0.7, reach * ( 0.35 + 1.1 * ray ) - far );
    float rays = smoothstep( 0.0, 0.10, near * ( 0.55 + 1.1 * ray ) + 0.5 * torn - 1.06 );
    float drops = smoothstep( 0.80, 0.84, drop + 0.20 * near ) * smoothstep( 0.0, 0.16, near );
    return max( rays * ( 0.55 + 0.45 * torn ), drops * 0.85 );
  }

  vec3 bakedLight( vec2 at ) {
    vec4 stored = texture2D( lightMap, at );
    vec4 light = stored * stored * uLightScale * uLevels;
    return ${(Object.values(LIGHT_COLOURS) as THREE.Color[])
      .map((c, i) => `light.${'xyzw'[i]} * vec3( ${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)} )`)
      .join(' + ')};
  }

  uniform vec4 uExpress;
  uniform float uBlue;
  // The lit train on the free track: a long row of windows on either side, and two headlights ahead of it.
  vec3 expressLight( vec3 at, vec3 facing ) {
    float aside = at.x - ${TRACK.free.toFixed(2)};
    vec2 off = vec2( sign( aside ) * ${(EXPRESS.half + 0.03).toFixed(2)} - aside, 1.4 - at.y );
    float far = max( 0.4, length( off ) );
    vec2 ends = uExpress.xy - at.z;
    ends *= inversesqrt( far * far + ends * ends );
    float row = 0.5 * ( ends.y - ends.x ) / far * clamp( dot( facing.xy, off ) / far * 0.85 + 0.15, 0.0, 1.0 );
    // Nothing of it falls under the carriages.
    row *= smoothstep( 0.0, 0.5, abs( aside ) - ${EXPRESS.half.toFixed(2)} + 0.25 );
    vec3 ahead = at - vec3( ${TRACK.free.toFixed(2)}, 0.65, uExpress.x );
    float way = max( 0.0, - ahead.z );
    float cone = way > 0.0 ? exp( - dot( ahead.xy, ahead.xy ) / ( 1.2 + 0.045 * way * way ) ) * clamp( 0.35 + facing.z, 0.0, 1.0 ) * smoothstep( 0.0, 3.0, way ) / ( 1.0 + 0.012 * way * way ) : 0.0;
    // The blue wave reaches further, and gets around corners.
    float glow = 0.5 * ( ends.y - ends.x ) / far * clamp( dot( facing.xy, off ) / far * 0.6 + 0.4, 0.0, 1.0 );
    return vec3( 1.0, 0.86, 0.62 ) * ( 4.2 * row * uExpress.z + 2.6 * cone * uExpress.w ) + vec3( 0.10, 0.52, 0.72 ) * uBlue * glow * ( 0.75 + 0.5 * texture2D( uNoise, vec2( at.z * 0.05 + uTime * 0.6, uTime * 0.23 ) ).r );
  }
`;

const COLOUR = /* glsl */ `
  #include <map_fragment>
  vec3 face = abs( vWorldFace );
  vec2 flat2 = face.y > 0.6 ? vWorld.xz : face.x > face.z ? vWorld.zy : vWorld.xy;
  float broad = texture2D( uNoise, flat2 * 0.061 + 0.13 ).r;
  float fine = texture2D( uNoise, flat2 * 0.37 ).g;
  float upright = 1.0 - smoothstep( 0.3, 0.7, face.y );
  float streak = texture2D( uNoise, flat2 * vec2( 0.19, 0.055 ) ).b;
  float stain = smoothstep( 0.42, 0.95, broad * 0.62 + fine * 0.38 );
  stain = max( stain, upright * smoothstep( 0.62, 0.98, streak ) * 0.85 );
  stain = max( stain, upright * ( 1.0 - smoothstep( 0.0, 0.9, vWorld.y + fine * 0.5 - 0.15 ) ) * 0.8 );
  #ifdef SURFACE_TILES
    float bare = smoothstep( 0.80, 0.815, broad * 0.8 + fine * 0.2 );
    float rim = smoothstep( 0.775, 0.80, broad * 0.8 + fine * 0.2 ) - bare;
    vec3 under = texture2D( uPlaster, flat2 * 0.45 ).rgb * 0.42;
    diffuseColor.rgb = mix( diffuseColor.rgb, under, bare ) * ( 1.0 - rim * 0.65 );
  #endif
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.30, 0.25, 0.18 ), stain * uGrime );
  diffuseColor.rgb *= 0.86 + 0.28 * fine;
  if ( uSplash.w > 0.0 ) {
    vec3 off = vWorld - uSplash.xyz;
    float far = length( off );
    if ( far < min( uSplash.w, 6.0 ) ) {
      vec2 on = face.y > 0.6 ? off.xz : face.x > face.z ? off.zy : off.xy;
      blood = splashed( on, far, uSplash.w, - dot( off, normalize( vWorldFace ) ) / far, clamp( 1.3 + log2( 0.3 * distance( cameraPosition, vWorld ) + 0.6 ), 0.8, 4.5 ) );
      diffuseColor.rgb = bloodied( diffuseColor.rgb, blood );
    }
  }
  #ifdef SURFACE_FLOOR
    float level = texture2D( uNoise, vWorld.xz * 0.047 + 0.31 ).r * 0.78 + texture2D( uNoise, vWorld.xz * 0.21 ).r * 0.22;
    level += smoothstep( 1.5, 5.0, abs( vWorld.x + 0.2 ) ) * -0.05;
    puddle = smoothstep( 0.52, 0.60, level );
    damp = smoothstep( 0.30, 0.55, level );
    diffuseColor.rgb *= mix( 1.0, 0.62, damp );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.62, 0.64, 0.56 ), puddle );
    float drops = 0.0, pooled = 0.0;
    for ( int i = 0; i < POOLS; i ++ ) {
      vec4 pool = uPools[ i ];
      if ( pool.z < 0.01 ) continue;
      vec2 off = vWorld.xz - pool.xy;
      float away = length( off ) / pool.z;
      if ( away > 2.6 ) continue;
      // Rough at the edge, with fingers that follow the unevenness of the floor.
      vec2 own = vWorld.xz + pool.w;
      float ragged = away + ( texture2D( uNoise, own * 0.62 ).r - 0.5 ) * 1.25 + ( texture2D( uNoise, own * 2.3 ).g - 0.5 ) * 0.32;
      pooled = max( pooled, smoothstep( 1.0, 0.86, ragged ) * ( 0.62 + 0.38 * smoothstep( 1.0, 0.45, ragged ) ) );
      // Spatter around it.
      drops = max( drops, smoothstep( 0.71, 0.76, texture2D( uNoise, own * 2.9 ).b + 0.12 * smoothstep( 2.0, 0.8, away ) ) * smoothstep( 2.6, 1.4, away ) );
    }
    pooled = max( pooled, drops * 0.8 );
    diffuseColor.rgb = bloodied( diffuseColor.rgb, pooled );
    blood = max( blood, pooled );
  #endif
  #ifdef SURFACE_WATER
    puddle = 1.0; damp = 1.0;
    diffuseColor.rgb = vec3( 0.012, 0.016, 0.014 );
  #endif
`;

const ROUGHNESS = /* glsl */ `
  #include <roughnessmap_fragment>
  roughnessFactor = clamp( roughnessFactor + ( stain * 0.25 - 0.04 ) * uGrime, 0.05, 1.0 );
  roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.42, damp );
  roughnessFactor = mix( roughnessFactor, 0.045, puddle );
  roughnessFactor = mix( roughnessFactor, 0.09, smoothstep( 0.2, 0.7, blood ) );
`;

const NORMAL = /* glsl */ `
  #include <normal_fragment_maps>
  #if defined( SURFACE_FLOOR ) || defined( SURFACE_WATER )
    vec2 drift = vec2( uTime * 0.011, uTime * -0.007 );
    vec2 ripple = vec2(
      texture2D( uNoise, vWorld.xz * 0.23 + drift ).r - texture2D( uNoise, vWorld.xz * 0.23 + drift + vec2( 0.012, 0.0 ) ).r,
      texture2D( uNoise, vWorld.zx * 0.23 - drift ).r - texture2D( uNoise, vWorld.zx * 0.23 - drift + vec2( 0.012, 0.0 ) ).r );
    vec3 waterNormal = normalize( ( viewMatrix * vec4( ripple.x * 0.16, 1.0, ripple.y * 0.16, 0.0 ) ).xyz );
    normal = normalize( mix( normal, waterNormal, max( puddle, blood * 0.85 ) ) );
  #endif
`;

const MAPS = /* glsl */ `
  // Bends the baked light by the surface detail, so bumps and joints still catch it.
  vec3 bumpWorld = inverseTransformDirection( normal, viewMatrix );
  vec3 toLight = vWorldFace.y < -0.5 ? vec3( 0.0, -1.0, 0.0 ) : normalize( vec3( clamp( - vWorld.x, -2.5, 2.5 ), max( 3.8 - vWorld.y, 0.4 ), 0.8 ) );
  float bend = clamp( ( dot( bumpWorld, toLight ) + 0.45 ) / ( dot( normalize( vWorldFace ), toLight ) + 0.45 ), 0.35, 1.7 );
  float blocked = ( lampLit + 0.35 ) / ( lampTotal + 0.35 );
  vec3 baked = bakedLight( vLightMapUv ) * PI * mix( bend, 1.0, puddle ) * blocked;
  if ( uExpress.z > 0.0 ) baked += expressLight( vWorld, bumpWorld );
  irradiance = baked;
  float reach = clamp( dot( baked, vec3( 0.333 ) ) * 1.6, 0.0, 1.0 );
  #if defined( USE_ENVMAP )
    #ifdef SIMPLE
      // Only wet and polished surfaces reflect.
      if ( material.roughness < 0.4 ) radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * reach;
    #else
      radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * reach;
    #endif
  #endif
  #if ( defined( SURFACE_FLOOR ) || defined( SURFACE_WATER ) ) && defined( MIRROR )
    vec4 mirrorAt = uReflectionMatrix * vec4( vWorld, 1.0 );
    vec2 mirrorUv = mirrorAt.xy / mirrorAt.w + ( bumpWorld.xz - vWorldFace.xz ) * mix( 0.05, 0.35, puddle );
    vec3 mirrored = textureLod( uReflection, mirrorUv, mix( material.roughness * 9.0, 0.0, puddle ) ).rgb;
    radiance = mix( radiance, mirrored, uMirror * max( max( puddle, damp * 0.85 ), blood * 0.9 ) );
  #endif
`;

/** What the shaking ground does to the scenery. `at` is a place in the station. */
const QUAKES = /* glsl */ `
  uniform float uQuake, uTime;
  // What hangs from the ceiling swings: the lower, the further. Every lamp has its own beat, and the columns stand still.
  vec3 swings( vec3 at ) {
    float free = step( 2.5, at.y ) * step( abs( at.x ), 4.75 ) * smoothstep( 0.38, 0.52, abs( abs( at.x ) - 2.4 ) );
    float beat = floor( at.z / 4.5 ) * 2.1 + step( 0.0, at.x ) * 1.3;
    vec2 way = vec2( 0.085 * sin( uTime * 8.3 + beat ) + 0.03 * sin( uTime * 31.0 + beat * 3.0 ), 0.05 * sin( uTime * 7.1 + beat * 2.0 ) );
    return vec3( way.x, 0.0, way.y ) * max( 0.0, 4.4 - at.y ) * free * uQuake;
  }
  // What stands around hops on the spot.
  vec3 rattles( vec3 at ) {
    return vec3( 0.005 * sin( uTime * 57.0 + at.z * 1.9 ), 0.016 * max( 0.0, sin( uTime * 43.0 + at.x * 2.1 + at.z * 1.7 ) ), 0.0 ) * uQuake;
  }
`;

/** How a part of the scenery moves when the ground shakes. */
export type Loose = 'fixed' | 'hangs' | 'stands';

/** A lamp's tube swings along with its lamp. */
export function letSwing(material: THREE.Material): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uQuake: shared.uQuake, uTime: shared.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${QUAKES}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += swings( ( modelMatrix * vec4( position, 1.0 ) ).xyz );');
  };
  material.customProgramCacheKey = () => 'swings';
}

/** Turns a normal material into one lit by the baked light maps. */
export function useBakedLight(material: THREE.MeshStandardMaterial, surface: Surface, grime: number, lightScale: THREE.Vector4, loose: Loose = 'fixed'): void {
  material.defines = { ...material.defines, POOLS, [`SURFACE_${surface.toUpperCase()}`]: '' };
  material.dithering = true;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, shotLight, { uLightScale: { value: lightScale }, uGrime: { value: grime }, uLoose: { value: new THREE.Vector2(Number(loose === 'hangs'), Number(loose === 'stands')) } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldFace;\nuniform vec2 uLoose;\n${QUAKES}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;\nvWorldFace = mat3( modelMatrix ) * normal;\nif ( uQuake > 0.0 ) transformed += swings( vWorld ) * uLoose.x + rattles( vWorld ) * uLoose.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lightmap_pars_fragment>', `#include <lightmap_pars_fragment>\n${PARS}`)
      .replace('#include <map_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <lights_fragment_maps>', MAPS);
  };
  material.customProgramCacheKey = () => `baked-${surface}`;
  hasSimpleVersion(material);
}
