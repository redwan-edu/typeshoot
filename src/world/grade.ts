import * as THREE from 'three';

/**
 * The colours of the film: cold greens and blues in the dark, while red lamps, blood and laser light stay strong.
 * It is part of the tone mapping that every material does anyway, so it costs nothing.
 */
const GRADE = /* glsl */ `
  vec3 CustomToneMapping( vec3 color ) {
    color = ACESFilmicToneMapping( color );
    float grey = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
    float most = max( color.r, max( color.g, color.b ) );
    float least = min( color.r, min( color.g, color.b ) );
    // Strong colours are left alone, and a little more of them comes out.
    float strong = smoothstep( 0.45, 0.85, ( most - least ) / max( most, 0.004 ) ) * smoothstep( 0.004, 0.06, most );
    vec3 cold = mix( vec3( grey ), color, 0.80 ) * mix( vec3( 0.78, 1.04, 1.10 ), vec3( 0.97, 1.01, 0.99 ), smoothstep( 0.0, 0.42, grey ) );
    vec3 vivid = max( mix( vec3( grey ), color, 1.10 ), 0.0 );
    color = mix( cold, vivid, strong );
    // Darker darks, so what glows has something to stand out against.
    color *= mix( 0.88, 1.0, smoothstep( 0.0, 0.10, grey ) );
    return saturate( color );
  }`;

const EMPTY = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

/** Call before anything is drawn. */
export function useFilmColours(renderer: THREE.WebGLRenderer): void {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  if (chunk.includes(EMPTY)) THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(EMPTY, GRADE);
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 2.1;
}
