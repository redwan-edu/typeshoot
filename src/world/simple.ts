import * as THREE from 'three';

/**
 * Materials that have a cheaper version for computers without a graphics card of their own. The define SIMPLE
 * switches it on: scenery then leaves out the shine of the ceiling lamps, whose light is baked in anyway.
 */
const materials = new Set<THREE.Material>();
let simple = false;

function mark(material: THREE.Material, on: boolean): void {
  if (on) (material.defines ??= {}).SIMPLE = '';
  else delete material.defines?.SIMPLE;
}

export function hasSimpleVersion<T extends THREE.Material>(material: T): T {
  materials.add(material);
  mark(material, simple);
  return material;
}

export function useSimple(on: boolean): void {
  if (on === simple) return;
  simple = on;
  for (const material of materials) {
    mark(material, on);
    material.needsUpdate = true;
  }
}

/** As if it were switched on or off, so shaders can be made for it. Call what you get back right after that. */
export function pretendSimple(on: boolean): () => void {
  for (const material of materials) mark(material, on);
  return () => {
    for (const material of materials) mark(material, simple);
  };
}

/** Leaves out all but the first `points` and `spots` lights in the simple version of a shader. */
export const fewerLights = (chunk: string, points: number, spots: number): string => {
  for (const [name, most] of [['POINT', points], ['SPOT', spots]] as const) {
    const loop = new RegExp(`(for \\( int i = 0; i < NUM_${name}_LIGHTS; i \\+\\+ \\) \\{)([\\s\\S]*?)(\\}\\s*#pragma unroll_loop_end)`);
    if (!loop.test(chunk)) throw new Error(`The lighting code has no loop over ${name} lights`);
    chunk = chunk.replace(loop, `$1\n#if ! defined( SIMPLE ) || UNROLLED_LOOP_INDEX < ${most}\n$2\n#endif\n$3`);
  }
  return chunk;
};
