import * as THREE from 'three';
import { shared } from '../world/shared';

/** Values every weapon material reads. */
export const weaponLook = {
  /** Light of the last shot on the gun and gloves, and where it comes from, seen from the eye. */
  uFlash: { value: new THREE.Color(0, 0, 0) },
  uFlashAt: { value: new THREE.Vector3() },
  /** 0 clean to 1 filthy. */
  uDirt: { value: 0 },
  uBlood: { value: 0 },
  /** 1 with your eye at the scope. */
  uEye: { value: 0 },
  /** The end of the scope you look into: height, and distance behind the grip. */
  uScopeAt: { value: new THREE.Vector2() },
};

export type Surface = 'metal' | 'cloth' | 'scope';

const PARS = /* glsl */ `
  uniform sampler2D uNoise;
  uniform vec3 uFlash;
  uniform vec3 uFlashAt;
  uniform float uDirt;
  uniform float uBlood;
  uniform float uEye;
  uniform vec2 uScopeAt;
  uniform vec4 uLevels;
  varying vec3 vAt;
`;

// Dirt and blood are placed by their position on the weapon, so they line up across parts and never slide.
const COLOUR = /* glsl */ `
  #include <map_fragment>
  #ifdef METAL
    // A scope looks out over the barrel. You never see your own gun through it.
    if ( uEye > 0.6 && vAt.z < uScopeAt.y - 0.05 ) discard;
  #endif
  #ifdef CLOTH
    // Lighter and warmer than the original, or the arms would vanish in the dark station.
    diffuseColor.rgb = pow( diffuseColor.rgb, vec3( 0.86 ) ) * vec3( 1.5, 1.42, 1.32 );
  #endif
  vec2 spot = vec2( vAt.z + vAt.x * 0.63, vAt.y - vAt.x * 0.41 );
  float broad = texture2D( uNoise, spot * 1.9 ).r;
  float fine = texture2D( uNoise, spot * 7.3 + 0.37 ).g;
  float muck = smoothstep( 1.02 - uDirt * 0.75, 1.12 - uDirt * 0.45, broad * 0.6 + fine * 0.4 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.055, 0.042, 0.028 ), muck * 0.75 );
  float splash = texture2D( uNoise, spot * 3.1 + 0.71 ).r * 0.74 + fine * 0.26;
  float edge = 1.0 - uBlood * 0.45;
  float wet = smoothstep( edge, edge + 0.035, splash ) * step( 0.001, uBlood );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.105, 0.004, 0.003 ), wet * 0.92 );
`;

const ROUGHNESS = /* glsl */ `
  #include <roughnessmap_fragment>
  roughnessFactor = clamp( mix( mix( roughnessFactor + ( fine - 0.5 ) * 0.16, 0.95, muck ), 0.2, wet ), 0.05, 1.0 );
`;

const METALNESS = /* glsl */ `
  #include <metalnessmap_fragment>
  metalnessFactor *= ( 1.0 - muck ) * ( 1.0 - wet );
`;

const GLOW = /* glsl */ `
  #include <emissivemap_fragment>
  // Light bounced back from the walls around the player. The live lamps don't include it.
  vec3 upright = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
  float above = 0.55 + 0.45 * dot( normal, upright );
  // In a blackout next to nothing is left of it.
  float anyLight = mix( 0.12, 1.0, smoothstep( 0.0, 0.3, dot( uLevels, vec4( 1.0 ) ) ) );
  totalEmissiveRadiance += ( diffuseColor.rgb * ( 1.0 - 0.6 * metalnessFactor ) + 0.004 ) * mix( vec3( 0.05, 0.047, 0.04 ), vec3( 0.15, 0.17, 0.175 ), above ) * ( 0.35 + 0.65 * uLevels.x ) * anyLight;
  // The flash of the laser.
  vec3 toFlash = uFlashAt + vViewPosition;
  float flashAway = dot( toFlash, toFlash );
  totalEmissiveRadiance += ( diffuseColor.rgb + 0.02 ) * uFlash * clamp( dot( normal, toFlash / sqrt( flashAway + 1e-5 ) ) * 0.7 + 0.3, 0.0, 1.0 ) / ( 0.35 + flashAway * 14.0 );
  #ifdef LAMPS
    // Small lamps painted on the housing: the only strong colours it has.
    float most = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
    float least = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
    totalEmissiveRadiance += diffuseColor.rgb * 2.6 * smoothstep( 0.12, 0.4, most - least ) * ( 1.0 - wet ) * ( 1.0 - muck );
  #endif
`;

const SHADE = /* glsl */ `
  #include <aomap_fragment>
  reflectedLight.indirectSpecular *= anyLight;
`;

// With your eye at the scope, the long tube folds up behind the eyepiece. That is what its lenses do to the picture:
// you see one round view instead of a small hole at the end of a pipe.
const FOLD = /* glsl */ `
  float deep = uScopeAt.y - transformed.z;
  float folded = uEye * smoothstep( 0.03, 0.055, deep );
  transformed.z = uScopeAt.y - mix( deep, min( deep, 0.03 + ( deep - 0.03 ) * 0.05 ), uEye );
  transformed.xy = mix( transformed.xy, vec2( 0.0, uScopeAt.x ) + ( transformed.xy - vec2( 0.0, uScopeAt.x ) ) * 1.95, folded );
`;

/** Adds dirt, blood and the light around you to a downloaded material. */
export function weaponMaterial(material: THREE.MeshStandardMaterial, surface: Surface, lamps = false): THREE.MeshStandardMaterial {
  material.side = surface === 'metal' || surface === 'scope' ? THREE.FrontSide : THREE.DoubleSide;
  material.defines = { ...material.defines, [surface.toUpperCase()]: '' };
  if (lamps) material.defines.LAMPS = '';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, weaponLook, { uNoise: shared.uNoise, uLevels: shared.uLevels });
    foldScope(shader, surface === 'scope');
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <map_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      .replace('#include <metalnessmap_fragment>', METALNESS)
      .replace('#include <emissivemap_fragment>', GLOW)
      .replace('#include <aomap_fragment>', SHADE);
  };
  material.customProgramCacheKey = () => `weapon ${surface}`;
  return material;
}

/** What burns in the energy cell of the laser rifle: slow swirls behind thick glass, brightest in the middle. */
export function plasma(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uNoise: shared.uNoise, uTime: { value: 0 }, uCharge: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vAt;
      varying float vFacing;
      void main() {
        vAt = position;
        vec4 seen = modelViewMatrix * vec4( position, 1.0 );
        vFacing = abs( dot( normalize( normalMatrix * normal ), normalize( - seen.xyz ) ) );
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime, uCharge;
      varying vec3 vAt;
      varying float vFacing;
      void main() {
        vec2 at = vec2( vAt.z * 3.1, atan( vAt.y - 0.12, vAt.x + 0.03 ) * 0.12 );
        float slow = texture2D( uNoise, at + vec2( uTime * 0.05, uTime * 0.013 ) ).r;
        float quick = texture2D( uNoise, at * 2.7 + vec2( - uTime * 0.11, slow * 0.25 ) ).g;
        float heat = smoothstep( 0.3, 0.85, slow * 0.6 + quick * 0.5 );
        float deep = pow( vFacing, 1.6 );
        vec3 glow = mix( vec3( 0.030, 0.0012, 0.001 ), vec3( 0.26, 0.006, 0.003 ), deep ) + vec3( 1.05, 0.085, 0.02 ) * heat * heat * deep;
        gl_FragColor = vec4( glow * uCharge + 0.004, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Parts without dirt that fold along with the scope: the glass and the lines in it. */
export function scopePart<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, weaponLook);
    foldScope(shader, true);
  };
  material.customProgramCacheKey = () => 'scope part';
  return material;
}

function foldScope(shader: { vertexShader: string }, folds: boolean): void {
  if (!folds) return;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float uEye;\nuniform vec2 uScopeAt;')
    .replace('#include <project_vertex>', `${FOLD}\n#include <project_vertex>`);
}
