import type { MasterKind } from './tuning';

/** One level of a run. It is cleared when everyone in it is dead. */
export interface Level {
  /** How many come, not counting the masters. */
  readonly zombies: number;
  /** Most of them on the platform at once. */
  readonly crowd: number;
  /** Seconds between two words. */
  readonly interval: number;
  /** From which grade of words to which, 1 to 10. See typing/grades.ts. */
  readonly grades: readonly [number, number];
  /**
   * Who comes at the end, once most of the others are dead: The Conductor is the tall one, The Hive the round one.
   * The Conductor goes first: next to the ten words of a Hive hardly any of his sentences would fit.
   */
  readonly masters: readonly MasterKind[];
}

/** More zombies and harder words from level to level. */
const LEVELS: readonly Level[] = [
  { zombies: 8, crowd: 4, interval: 4.2, grades: [1, 1], masters: [] },
  { zombies: 12, crowd: 5, interval: 3.6, grades: [2, 2], masters: [] },
  { zombies: 14, crowd: 6, interval: 3.2, grades: [2, 3], masters: ['conductor'] },
  { zombies: 16, crowd: 7, interval: 2.9, grades: [3, 4], masters: ['conductor', 'conductor'] },
  { zombies: 18, crowd: 8, interval: 2.7, grades: [4, 5], masters: ['hive'] },
  { zombies: 20, crowd: 9, interval: 2.5, grades: [5, 6], masters: ['conductor', 'hive'] },
  { zombies: 22, crowd: 9, interval: 2.35, grades: [6, 7], masters: ['conductor', 'conductor', 'hive'] },
  { zombies: 24, crowd: 10, interval: 2.2, grades: [7, 8], masters: ['conductor', 'hive', 'hive'] },
  { zombies: 26, crowd: 10, interval: 2.1, grades: [8, 9], masters: ['conductor', 'conductor', 'hive', 'hive'] },
  { zombies: 28, crowd: 10, interval: 2, grades: [9, 10], masters: ['conductor', 'conductor', 'hive', 'conductor', 'hive'] },
];
/** There is no last level. After the last one above, each brings so many more, words that come faster, and one more master. */
const ENDLESS = { zombies: 2, by: 0.95, masters: 8 } as const;
/** Words never come faster than this, in seconds. */
export const LEAST_INTERVAL = 1;

/** What level `number` is like. The first one is 1. */
export function levelOf(number: number): Level {
  const made = LEVELS[number - 1];
  if (made) return made;
  const last = LEVELS.at(-1)!;
  const more = number - LEVELS.length;
  const masters = Array.from({ length: Math.min(ENDLESS.masters, last.masters.length + more) }, (_, i) => last.masters[i % last.masters.length]!);
  return { ...last, zombies: last.zombies + ENDLESS.zombies * more, interval: Math.max(LEAST_INTERVAL, last.interval * ENDLESS.by ** more), masters };
}

/** Everyone in a level, the masters too. */
export const countOf = ({ zombies, masters }: Level): number => zombies + masters.length;

/** How far someone is after so many kills: the level they are in, how many they have killed there, and how many masters there were up to now at most. */
export function reachedBy(kills: number): { level: number; killed: number; masters: number } {
  let [level, killed, masters] = [1, kills, 0];
  for (let now = levelOf(level); killed >= countOf(now); now = levelOf(++level)) {
    killed -= countOf(now);
    masters += now.masters.length;
  }
  return { level, killed, masters: masters + Math.min(killed, levelOf(level).masters.length) };
}

/** Between two levels, in seconds. */
export const BREAK = {
  /** From the last death until "Level cleared". */
  after: 1.2,
  /** From there until the next level begins. */
  lasts: 4.2,
} as const;
