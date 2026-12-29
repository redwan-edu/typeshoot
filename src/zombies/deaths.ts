import type { Gore } from '../config/settings';
import type { ZombieKind } from '../config/tuning';
import { fallOf, type Ending } from './falls';
import type { Fall } from './ragdoll';

/** Something that happens to a dying zombie, besides falling. */
export type Beat =
  /** The Spitter's throat bursts, and its own acid eats into its chest. */
  | 'throat'
  /** The Screamer's head breaks open, and light comes out. */
  | 'splits'
  | 'bursts'
  /** The Conductor's lamp shatters. */
  | 'lamp'
  /** The ghost train takes The Conductor along. */
  | 'taken'
  /** One of The Hive's bodies tears off. */
  | 'tears'
  /** What is left of The Hive comes down, and throws up the water on the floor. */
  | 'caves'
  | 'wave'
  /** It turns to ash. */
  | 'ash';

export interface Death {
  /** Seconds it stays on its feet before it falls. */
  readonly stands: number;
  readonly fall: Fall;
  /** When each thing happens, in seconds, in order. `body` counts from 1 and is only for `tears`. */
  readonly beats: readonly { readonly at: number; readonly beat: Beat; readonly body?: number }[];
}

/** Seconds a Bloater swells before it bursts, and a Screamer's head holds together. */
export const SWELLS = 0.42;
const CRACKS = 0.36;
/** When the ghost train reaches The Conductor. Everything around it is slowed down by then: see SLOW. */
export const TRAIN_COMES = 0.4;
/** The Hive's bodies come off one by one, and then the rest gives way. */
const TEARS = { from: 0.05, every: 0.105 } as const;
const CAVES = 0.7;
/** From when the heap starts to come down until it hits the floor. */
const LANDS = 0.36;
/** Seconds until it turns to ash, for those who don't want to see blood. */
const ASH = 0.75;

/** How a zombie of this kind ends. With reduced gore nothing tears, and everything turns to ash instead. */
export function deathOf(kind: ZombieKind, about: Ending, random: () => number, gore: Gore): Death {
  const fall = fallOf(kind, about, random);
  const full = gore === 'full';
  const ash = (at: number) => (full ? [] : [{ at, beat: 'ash' as const }]);
  switch (kind) {
    case 'spitter':
      return { stands: 0, fall, beats: [{ at: 0, beat: 'throat' }, ...ash(ASH)] };
    case 'screamer':
      return { stands: CRACKS, fall, beats: [{ at: CRACKS, beat: 'splits' }, ...ash(CRACKS + ASH)] };
    case 'bloater':
      return { stands: SWELLS, fall, beats: [{ at: SWELLS, beat: 'bursts' }, ...ash(SWELLS + ASH * 0.6)] };
    case 'conductor':
      return { stands: 0, fall, beats: [{ at: 0, beat: 'lamp' }, { at: TRAIN_COMES, beat: 'taken' }] };
    case 'hive':
      return {
        stands: CAVES, fall,
        beats: [
          ...(full ? shuffled(random).map((body, i) => ({ at: TEARS.from + i * TEARS.every, beat: 'tears' as const, body })) : []),
          { at: CAVES, beat: 'caves' }, { at: CAVES + LANDS, beat: 'wave' }, ...ash(CAVES + LANDS + 0.2),
        ],
      };
    default:
      return { stands: 0, fall, beats: ash(ASH) };
  }
}

/** The numbers 1 to 6 in any order. */
function shuffled(random: () => number): number[] {
  const all = [1, 2, 3, 4, 5, 6];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [all[i], all[j]] = [all[j]!, all[i]!];
  }
  return all;
}
