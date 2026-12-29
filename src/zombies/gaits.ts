import type { PoseBone } from './moves';
import type { ZombieTypeName } from './zombieTypes';

/** How one type of zombie on two legs carries itself. */
export interface Gait {
  /** Recorded walks to choose from. Each can also be played with left and right swapped. */
  readonly walks: readonly string[];
  /** Recorded way of standing. */
  readonly stand: string;
  /** Extra lean of a bone and everything beyond it, in degrees: forwards, to its left side, turned to its left. */
  readonly posture: Partial<Record<PoseBone, readonly [number, number, number]>>;
  /** Quickest and slowest the recording may be played. Beyond that the steps get longer or shorter. */
  readonly tempo: readonly [number, number];
  /** How much of the way the head turns to you, and how quickly it follows, in seconds. */
  readonly gaze: readonly [share: number, lag: number];
  /** How much the head and shoulders jerk, 0 to 1. */
  readonly twitch: number;
  /** Extra up and down of the whole body with every step, in leg lengths. */
  readonly stomp?: number;
  /** How far the belly swings, 0 to 1. */
  readonly belly?: number;
}

export type BipedName = Exclude<ZombieTypeName, 'crawler' | 'hive'>;

export const GAITS: Record<BipedName, Gait> = {
  walker: {
    walks: ['limp_l', 'limp_r', 'drag_l', 'drag_r', 'zombie_1', 'zombie_2', 'drunk_1'], stand: 'zombie_stand', tempo: [0.8, 1.5], gaze: [0.75, 0.45], twitch: 0.12,
    posture: { spine_1: [5, 0, 0], spine_4: [5, 0, 0], neck_1: [4, 0, 0] },
  },
  runner: {
    walks: ['wild', 'wild_legs', 'reel', 'zombie_run'], stand: 'drunk_stand', tempo: [0.8, 1.7], gaze: [0.9, 0.2], twitch: 0.35,
    posture: { spine_1: [16, 0, 0], spine_4: [8, 0, 0], neck_1: [-6, 0, 0], head: [-10, 0, 0] },
  },
  spitter: {
    walks: ['bent', 'pendulum'], stand: 'pendulum_stand', tempo: [0.8, 1.5], gaze: [0.7, 0.7], twitch: 0.08,
    posture: { spine_1: [4, 0, 0], spine_4: [6, 0, 0], neck_1: [14, 0, 0], neck_2: [4, 0, 0], head: [-16, 0, 0] },
  },
  armoured: {
    walks: ['stiff', 'swat', 'march'], stand: 'swat_stand', tempo: [0.8, 1.6], gaze: [0.6, 0.6], twitch: 0.04, stomp: 0.012,
    posture: { spine_1: [4, 0, 0], arm_l: [0, 9, 0], arm_r: [0, -9, 0], head: [-3, 0, 0] },
  },
  bloater: {
    walks: ['wide', 'back', 'heavy'], stand: 'heavy_stand', tempo: [0.8, 1.5], gaze: [0.7, 0.8], twitch: 0.05, belly: 1,
    posture: { spine_1: [-5, 0, 0], spine_4: [-3, 0, 0], arm_l: [0, 18, 0], arm_r: [0, -18, 0], head: [6, 0, 0] },
  },
  screamer: {
    walks: ['robot', 'drunk_2', 'stiff'], stand: 'drunk_stand', tempo: [0.8, 1.8], gaze: [0.8, 0.12], twitch: 1,
    posture: { spine_1: [-2, 0, 0], spine_4: [6, 0, 0], head: [-6, 0, 0] },
  },
  brute: {
    walks: ['big', 'swagger'], stand: 'swagger_stand', tempo: [0.6, 1.2], gaze: [0.8, 0.5], twitch: 0.03, stomp: 0.03,
    posture: { spine_1: [10, 0, 0], spine_3: [7, 0, 0], spine_5: [6, 0, 0], neck_1: [-10, 0, 0], head: [-14, 0, 0], arm_l: [0, 8, 0], arm_r: [0, -8, 0] },
  },
  conductor: {
    walks: ['drag_r', 'old'], stand: 'old_stand', tempo: [0.7, 1.3], gaze: [0.8, 0.8], twitch: 0.03, stomp: 0.02,
    posture: { spine_1: [4, 0, 0], spine_3: [5, 3, 0], neck_1: [4, 0, 0], head: [-4, 0, 0] },
  },
};
