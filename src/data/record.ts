import { version } from '../../package.json';
import type { Simulation } from '../core/simulation';
import type { Run } from './protocol';

/** Takes down a finished run. Returns null if there is nothing worth keeping, or if developer options helped. */
export function takeDown({ difficulty, score, kills, time, typing, damageOff, spawningOff, skipped }: Simulation, playedAt = Date.now()): Run | null {
  if (score.points === 0 || damageOff || spawningOff || skipped) return null;
  return {
    id: crypto.randomUUID(),
    difficulty,
    score: score.points,
    kills,
    letters: typing.correct,
    typos: typing.wrong,
    clean: typing.counted,
    typingTime: typing.counting,
    bestCombo: score.bestStreak,
    duration: time,
    missed: Object.fromEntries(typing.worst(26).map(({ letter, times }) => [letter, times])),
    version,
    playedAt,
  };
}
