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
  /** The lit train on the free track: where its front and its rear are along it, and how bright its windows and its headlights are. */
  uExpress: { value: new THREE.Vector4() },
  /** The blue wave around that train, as light on everything beside the track. 0 without it. */
  uBlue: { value: 0 },
  /** How hard the ground shakes, 0 to 1. Lamps, cables and signs swing, and loose things rattle. */
  uQuake: { value: 0 },
  /** Pools of blood, filled in by effects/pools.ts. */
  uPools: { value: Array.from({ length: POOLS }, () => new THREE.Vector4()) },
};
