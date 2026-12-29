import type { ZombieKind } from '../config/tuning';
import type { Fall } from './ragdoll';

/** What is known about a zombie at the moment it dies. */
export interface Ending {
  /** Whether it comes down on its face or on its back. */
  readonly forward: boolean;
  /** Metres per second it was walking. */
  readonly speed: number;
  /** Which side the last shot hit: -1 its right, 1 its left. */
  readonly side: number;
  /** Thrown over by a burst instead of a laser. */
  readonly blown: boolean;
}

type Style = (about: Ending, any: (low: number, high: number) => number) => Fall;

/** The knees go, it stays up on them for a moment, and tips over. */
const buckle: Style = ({ side }, any) => ({
  legs: [any(0.05, 0.15), any(0.1, 0.3)], back: any(0.8, 1.2), arms: 0.3, neck: 0.06,
  pushes: [[0, 'skull', side * 0.6, 0, -3], [any(0.5, 0.75), 'chest', side * 0.8, 0, any(1.6, 2.8)]],
});

/** One leg folds and it goes down over it. */
const topple: Style = ({ side, speed }, any) => ({
  legs: side > 0 ? [0.04, any(0.4, 0.6)] : [any(0.4, 0.6), 0.04], back: any(0.4, 0.7), arms: 0.2, neck: 0.05,
  pushes: [[0, 'skull', 0, 0.2, -2.5], [0.12, 'chest', (Math.sign(side) || 1) * any(1.2, 2.4), 0, 1.2 + speed]],
});

/** Its legs stop but the rest keeps running. */
const dive: Style = ({ side, speed }, any) => ({
  legs: [any(0, 0.08), any(0.05, 0.15)], back: any(0.35, 0.55), arms: any(0.1, 0.3), neck: 0.05,
  pushes: [[0, 'skull', side * 0.5, 0, -1.5], [0.04, 'chest', side * 0.8, 0.4, 2 + speed * 0.8], [0.04, 'hips', 0, 0.6, 0.8 + speed * 0.4]],
});

/** Thrown on its back, stiff as a board. */
const plank: Style = ({ side }, any) => ({
  legs: [any(0.6, 0.9), any(0.6, 0.9)], back: any(0.8, 1.1), arms: any(0.25, 0.5), neck: 0.1,
  pushes: [[0, 'skull', side * 1.2, 0, -6], [0, 'chest', side, 0, -any(2.8, 3.8)], [0, 'shoulder_l', 0, 0, -1.4], [0, 'shoulder_r', 0, 0, -1.4]],
});

/** The shot turns it round on one leg. */
const spin: Style = ({ side }, any) => {
  const way = Math.sign(side) || 1;
  return {
    legs: way > 0 ? [any(0.1, 0.2), any(0.4, 0.6)] : [any(0.4, 0.6), any(0.1, 0.2)], back: any(0.5, 0.7), arms: 0.12, neck: 0.06,
    pushes: [[0, 'skull', way * -1, 0.2, -5], [0, way > 0 ? 'shoulder_l' : 'shoulder_r', 0, 0, -any(6, 8)], [0, way > 0 ? 'shoulder_r' : 'shoulder_l', 0, 0, any(2.5, 4)], [0.1, 'chest', way * -0.6, 0, -1.6]],
  };
};

/** Sits down hard, then lies back. */
const sit: Style = ({ side }, any) => ({
  legs: [any(0.05, 0.12), any(0.05, 0.12)], back: any(0.6, 0.9), arms: 0.25, neck: 0.05,
  pushes: [[0, 'skull', 0, 0.2, -4], [0.02, 'hips', side * 0.4, 0, -3.4], [any(0.4, 0.6), 'chest', side * 0.7, 0, -any(1.6, 2.6)]],
});

/** The head snaps back and everything goes at once, like a puppet whose strings are cut. */
const crumple: Style = ({ side }, any) => ({
  legs: [any(0, 0.06), any(0.02, 0.1)], back: any(0.12, 0.25), arms: 0.05, neck: 0.03,
  pushes: [[0, 'skull', side, 0.4, -6], [0.1, 'hips', any(-0.5, 0.5), 0, any(-0.6, 0.6)], [0.3, 'chest', side * 0.9, 0, any(-0.8, 1.2)]],
});

/** Staggers a step back with its arms in the air, and then goes over. */
const reel: Style = ({ side }, any) => ({
  legs: side > 0 ? [any(0.2, 0.3), any(0.5, 0.7)] : [any(0.5, 0.7), any(0.2, 0.3)], back: any(0.6, 0.8), arms: any(0.05, 0.12), neck: 0.04,
  pushes: [[0, 'skull', side * 0.8, 0.5, -6.5], [0, 'wrist_l', 1.5, 4.5, -1], [0, 'wrist_r', -1.5, 4.5, -1], [0.08, 'chest', side * 0.8, 0, -any(1.8, 2.6)]],
});

/** Trips at full speed: down on its face, and over its own head. */
const somersault: Style = ({ side, speed }, any) => ({
  legs: [any(0.5, 0.7), any(0.4, 0.6)], back: any(0.6, 0.8), arms: any(0.15, 0.3), neck: 0.5, trips: true, grip: 0.6, rises: 4,
  pushes: [
    [0, 'skull', side * 0.5, -3.4, 0.6], [0, 'chest', side * 0.4, -1.8, 1.4 + speed * 0.25], [0, 'hips', 0, 2.7, 2.2 + speed * 0.35],
    [0, 'hip_l', 0, 2.5, 2 + speed * 0.3], [0, 'hip_r', 0, 2.5, 2 + speed * 0.3],
    [0.02, 'ankle_l', 0, 3.6, any(1, 2)], [0.02, 'ankle_r', 0, 3.4, any(1, 2)], [0.02, 'knee_l', 0, 3, 1], [0.02, 'knee_r', 0, 3, 1],
  ],
});

/** One leg is gone from under it: it lands on a shoulder and rolls on sideways. */
const roll: Style = ({ side, speed }, any) => {
  const way = Math.sign(side) || (any(0, 1) < 0.5 ? 1 : -1);
  return {
    legs: way > 0 ? [0, any(0.3, 0.5)] : [any(0.3, 0.5), 0], back: any(0.7, 0.9), arms: any(0.2, 0.35), neck: 0.3, trips: true, grip: 0.45,
    pushes: [
      [0, 'skull', way * 2.4, -1, 0.5], [0, way > 0 ? 'shoulder_l' : 'shoulder_r', way * 2.2, -2.6, 1 + speed * 0.3], [0, way > 0 ? 'shoulder_r' : 'shoulder_l', way * 3.4, 1.8, 1.6 + speed * 0.4],
      [0, 'hips', way * 2, 0.6, 1.4 + speed * 0.35], [0.16, way > 0 ? 'hip_r' : 'hip_l', way * 2.6, 2.2, 0.8],
    ],
  };
};

/** Straight down on its chest, and on over the wet tiles. */
const plough: Style = ({ side, speed }, any) => ({
  legs: [any(0, 0.05), any(0, 0.08)], back: any(0.5, 0.7), arms: any(0.35, 0.5), neck: 0.25, trips: true, grip: 0.22,
  pushes: [[0, 'skull', side * 0.4, -1.2, 1.4], [0, 'chest', side * 0.4, -1.6, 2 + speed * 0.55], [0, 'hips', 0, 0.3, 1.6 + speed * 0.5], [0, 'ankle_l', 0, 1.6, 0.5], [0, 'ankle_r', 0, 1.2, 0.5]],
});

const FORWARDS: readonly Style[] = [buckle, topple, crumple, dive];
const BACKWARDS: readonly Style[] = [plank, spin, sit, reel, crumple];
/** What a Runner does. It never just stands there and falls over. */
const TRIPS: readonly Style[] = [somersault, roll, plough, dive];

/** Those that always go in a way of their own. */
const OWN: Partial<Record<ZombieKind, Style>> = {
  // The arms give out. The rest slides on over the wet floor.
  crawler: ({ side }, any) => ({
    legs: [0, 0], back: 0.4, arms: any(0.02, 0.08), neck: any(0.1, 0.2), yields: 0.2, grip: 0.055,
    pushes: [[0, 'skull', side * 0.6, 0.6, -1.5], [0, 'chest', side * 0.4, -1.2, any(2.4, 3)], [0, 'hips', side * 0.3, 0, any(2.4, 3)], [0, 'tail', side * 0.4, 0, 2.5], [0.02, 'wrist_l', 1.6, 0, any(-1.5, 0)], [0.02, 'wrist_r', -1.6, 0, any(-1.5, 0)]],
  }),
  // So much steel falls all at once.
  armoured: ({ forward, side }, any) => ({ legs: [any(0.3, 0.45), any(0.3, 0.45)], back: 1.4, arms: 0.7, neck: 0.4, pushes: [[0, 'skull', side, 0, forward ? 3 : -7], [0, 'chest', side, 0, forward ? any(4, 5) : -any(4.5, 6)]] }),
  // Down on one knee, still holding itself up, and then the whole hill comes down.
  brute: ({ side }, any) => ({ legs: side > 0 ? [0.05, any(1.1, 1.4)] : [any(1.1, 1.4), 0.05], back: any(1.6, 1.9), arms: 0.9, neck: 0.5, pushes: [[0, 'skull', side, 0, -3], [any(0.95, 1.2), 'chest', side * 0.8, 0, any(3.5, 4.5)]] }),
  // The scream throws its head back and the body follows.
  screamer: ({ side }, any) => ({ legs: [any(0.5, 0.7), any(0.35, 0.5)], back: any(0.5, 0.7), arms: any(0.5, 0.8), neck: 0.02, pushes: [[0, 'face', side, 2, -7], [0, 'skull', side, 0, -6], [0.1, 'chest', side, 0, -2.6]] }),
  bloater: ({ side }, any) => ({ legs: [0.02, 0.05], back: 0.12, arms: 0.05, neck: 0.03, pushes: [[0, 'belly', 0, 3, any(-3, -1)], [0, 'chest', side * 2, 3.5, -4], [0, 'wrist_l', 5, 5, 0], [0, 'wrist_r', -5, 5, 0], [0, 'skull', side * 2, 2, -4]] }),
  // Its head snaps back. The shaking ground does the rest: see Stagger.
  conductor: ({ side }) => ({ legs: [0, 0], back: 0, arms: 0, neck: 0, yields: 0.3, leaves: true, pushes: [[0, 'skull', side * 1.5, 0.6, -5], [0, 'face', side, 0.6, -4], [0, 'wrist_l', 2.5, 4, 0], [0, 'wrist_r', -2.5, 4, 0], [0.03, 'chest', side * 0.4, 0, -1.8]] }),
};

/** Chooses how a zombie comes down. */
export function fallOf(kind: ZombieKind, about: Ending, random: () => number): Fall {
  const any = (low: number, high: number) => low + (high - low) * random();
  const styles = kind === 'runner' ? TRIPS : about.forward ? FORWARDS : BACKWARDS;
  const style = OWN[kind] ?? styles[Math.floor(random() * styles.length)]!;
  const fall = style(about, any);
  if (!about.blown) return fall;
  return { ...fall, legs: [0, 0.05], pushes: [[0, 'chest', any(-3, 3), 4, any(-8, -4)], [0, 'hips', any(-2, 2), 4, any(-6, -3)], [0, 'skull', 0, 1, -4]] };
}
