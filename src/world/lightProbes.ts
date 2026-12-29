import * as THREE from 'three';
import { EXPRESS, TRACK } from '../config/tuning';
import type { Assets } from './assets';
import type { LightLevels } from './lightShow';
import { shared } from './shared';
import { LIGHT_COLOURS } from './materials';

interface ProbeFile {
  /** First position, step and count. */
  x: [number, number, number];
  distance: [number, number, number];
  heights: [number, number];
  scale: [number, number, number, number];
  light: string;
}

const GROUPS = ['steady', 'flicker', 'train', 'red'] as const;
/** How much of the train's light falls on surfaces that face right, left, up, down, towards the player and away from them. */
const SHINES = [0.06, 1, 0.4, 0.25, 0.45, 0.45] as const;
/** Two heights, each with light from six directions: right, left, up, down, player's side, far side. */
export const PROBE_VALUES = 12;

/**
 * The station's own light at points in the air, made by tools/light_probes.py. Moving things read it so they
 * darken between lamps and pick up the colour of whatever is near them.
 */
export class LightProbes {
  /** Heights of the two layers in metres. */
  readonly heights: readonly [number, number];
  private readonly values: Float32Array;

  constructor(private readonly file: ProbeFile) {
    this.heights = file.heights;
    const bytes = Uint8Array.from(atob(file.light), (c) => c.charCodeAt(0));
    this.values = Float32Array.from(bytes, (b, i) => (b / 255) ** 2 * file.scale[i % 4]!);
    const expected = file.x[2] * file.distance[2] * PROBE_VALUES * 4;
    if (bytes.length !== expected) throw new Error(`The light grid has ${bytes.length} values instead of ${expected}`);
  }

  static async load({ json }: Pick<Assets, 'json'>): Promise<LightProbes> {
    return new LightProbes(await json<ProbeFile>('station/probes.json'));
  }

  /** Writes the light around a place into `out` (12 colours, the lower height first). */
  sample(x: number, distance: number, levels: LightLevels, out: readonly THREE.Vector3[]): void {
    const [x0, stepX, countX] = this.file.x;
    const [d0, stepD, countD] = this.file.distance;
    const u = THREE.MathUtils.clamp((x - x0) / stepX, 0, countX - 1.001);
    const v = THREE.MathUtils.clamp((distance - d0) / stepD, 0, countD - 1.001);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [u - i, v - j];
    const corners = [
      [j * countX + i, (1 - a) * (1 - b)],
      [j * countX + i + 1, a * (1 - b)],
      [(j + 1) * countX + i, (1 - a) * b],
      [(j + 1) * countX + i + 1, a * b],
    ] as const;
    for (let k = 0; k < PROBE_VALUES; k++) {
      const layer = k < 6 ? 0 : countX * countD;
      const target = out[k]!.set(0, 0, 0);
      GROUPS.forEach((group, g) => {
        let light = 0;
        for (const [at, weight] of corners) light += this.values[((layer + at) * 6 + (k % 6)) * 4 + g]! * weight;
        const colour = LIGHT_COLOURS[group];
        light *= levels[group] * Math.PI;
        target.x += colour.r * light;
        target.y += colour.g * light;
        target.z += colour.b * light;
      });
    }
    this.addTrain(x, distance, out);
  }

  /** The lit train and its blue wave shine on whoever is beside them, mostly from the left. */
  private addTrain(x: number, distance: number, out: readonly THREE.Vector3[]): void {
    const { x: nose, y: tail, z: bright } = shared.uExpress.value;
    if (bright === 0) return;
    const { smoothstep } = THREE.MathUtils;
    const there = smoothstep(-distance, nose - 5, nose + 2) * (1 - smoothstep(-distance, tail - 3, tail + 5));
    const near = there / (1 + ((x - TRACK.free - EXPRESS.half) / 2.2) ** 2);
    if (near < 0.004) return;
    const [blue, warm] = [shared.uBlue.value * near * Math.PI, bright * near * Math.PI];
    out.forEach((target, k) => {
      const share = SHINES[k % 6]!;
      target.x += (0.05 * blue + 0.16 * warm) * share;
      target.y += (0.24 * blue + 0.14 * warm) * share;
      target.z += (0.33 * blue + 0.1 * warm) * share;
    });
  }
}
