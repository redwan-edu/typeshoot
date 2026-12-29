import * as THREE from 'three';
import { POOLS } from '../effects/pools';

/** Values that many materials read. Changing one here changes them all. */
export const shared = {
  uLevels: { value: new THREE.Vector4(1, 1, 1, 1) },
  uTime: { value: 0 },
  uNoise: { value: null as THREE.Texture | null },
  uPlaster: { value: null as THREE.Texture | null },
  uReflection: { value: null as THREE.Texture | null },
  uReflectionMatrix: { value: new THREE.Matrix4() },
  /** How much of it the puddles show, 0 to 1. */
  uMirror: { value: 0 },
  /** 0 for those who don't want to see blood. */
  uGore: { value: 1 },
  /** Where The Hive burst, and how far its blood has flown from there, in metres. It sticks to everything it hits. */
  uSplash: { value: new THREE.Vector4() },
  /** Pools of blood, filled in by effects/pools.ts. */
  uPools: { value: Array.from({ length: POOLS }, () => new THREE.Vector4()) },
};
