import * as THREE from 'three';

/** Most pools of blood at the same time. The oldest makes room. */
export const POOLS = 20;

interface Pool {
  readonly size: number;
  readonly wait: number;
  time: number;
}

/** Seconds until a pool has two thirds of its size. */
const SPREADS = 3.4;

/** Blood that spreads over the floor. The station's floor draws it: see materials.ts. */
export class Pools {
  /** For each pool its x, z and how far it has spread, in metres, and a number that makes its outline its own. */
  readonly places = Array.from({ length: POOLS }, () => new THREE.Vector4());
  private readonly pools: (Pool | null)[] = this.places.map(() => null);
  private next = 0;

  constructor(private readonly random: () => number = Math.random) {}

  /** `size` in metres from the middle to the edge. It starts after `wait` seconds. */
  add(x: number, z: number, size: number, wait = 0): void {
    this.places[this.next]!.set(x, z, 0, this.random() * 40);
    this.pools[this.next] = { size, wait, time: 0 };
    this.next = (this.next + 1) % POOLS;
  }

  update(dt: number): void {
    this.pools.forEach((pool, i) => {
      if (!pool) return;
      pool.time += dt;
      this.places[i]!.z = pool.size * (1 - Math.exp(-Math.max(0, pool.time - pool.wait) / SPREADS));
    });
  }

  clear(): void {
    this.pools.fill(null);
    for (const place of this.places) place.set(0, 0, 0, 0);
    this.next = 0;
  }
}
