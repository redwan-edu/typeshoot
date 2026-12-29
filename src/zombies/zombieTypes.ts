/** Facts about each zombie's model that the graphics need. Rules such as speed and strength live in config/tuning.ts. */
export interface ZombieType {
  /** Shoulder to shoulder with the arms down, in metres. */
  readonly width: number;
  /** Metres it covers in one round of its walking movement. */
  readonly stride: number;
  /** Distances in metres at which it changes to its lighter versions. */
  readonly detailFrom: readonly number[];
  /** A part that shines by itself: the bone it sits on, its size in metres, and its colour. */
  readonly glow?: { readonly bone: string; readonly radius: number; readonly colour: readonly [number, number, number] };
}

const REGULAR = [0, 5.5, 12] as const;
/** Masters are bigger and more detailed, and have one lighter version. */
const MASTER = [0, 13] as const;

export const ZOMBIE_TYPES = {
  walker: { width: 1.0, stride: 1.05, detailFrom: REGULAR },
  runner: { width: 1.0, stride: 1.08, detailFrom: REGULAR },
  spitter: { width: 1.0, stride: 1.21, detailFrom: REGULAR, glow: { bone: 'throat', radius: 0.135, colour: [0.30, 0.52, 0.10] } },
  crawler: { width: 0.95, stride: 0.72, detailFrom: REGULAR },
  armoured: { width: 1.0, stride: 1.05, detailFrom: REGULAR },
  bloater: { width: 1.2, stride: 1.06, detailFrom: REGULAR },
  screamer: { width: 0.95, stride: 1.16, detailFrom: REGULAR },
  brute: { width: 1.6, stride: 1.53, detailFrom: REGULAR },
  conductor: { width: 2.2, stride: 1.75, detailFrom: MASTER, glow: { bone: 'lens', radius: 0.16, colour: [3.2, 1.5, 0.9] } },
  hive: { width: 2.9, stride: 0.35, detailFrom: MASTER },
} as const satisfies Record<string, ZombieType>;

export type ZombieTypeName = keyof typeof ZOMBIE_TYPES;
