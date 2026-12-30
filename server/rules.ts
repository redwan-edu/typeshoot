/** Decides whether a run can really have happened. The numbers come from the game's own rules, so they always match. */
import { LEAST_INTERVAL, reachedBy } from '../src/config/levels';
import { DIFFICULTIES, SCORE, SPAWN, WORD_PACE, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import type { Run } from '../src/data/protocol';

/** Nobody types faster than this for a whole run. The world record is around 220. */
const FASTEST = 300;
/** A short burst, or a clock that was slightly off. */
const SPARE_LETTERS = 40;
const SPARE_SECONDS = 15;
const LONGEST_RUN = 8 * 60 * 60;
/** At least as long as anything there is to type in one piece. */
export const LONGEST_WORD = 60;

const KINDS = Object.keys(ZOMBIES) as ZombieKind[];
const DEAREST = Math.max(...KINDS.filter((kind) => !ZOMBIES[kind].master).map((kind) => SCORE.kill[kind]));
const MASTER = Math.max(...KINDS.filter((kind) => ZOMBIES[kind].master).map((kind) => SCORE.kill[kind]));

const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) < 2 ** 31;
const isTime = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Makes sure that something sent to the server has the shape of a run. */
export function readRun(sent: unknown): Run | null {
  if (typeof sent !== 'object' || sent === null) return null;
  const { id, difficulty, score, kills, letters, typos, clean, typingTime, bestCombo, duration, missed, version, playedAt } = sent as Record<keyof Run, unknown>;
  const level = DIFFICULTIES.find((name) => name === difficulty);
  if (typeof id !== 'string' || !UUID.test(id) || !level) return null;
  if (!isCount(score) || !isCount(kills) || !isCount(letters) || !isCount(typos) || !isCount(bestCombo)) return null;
  if (clean !== undefined && !isCount(clean)) return null;
  if (!isTime(typingTime) || !isTime(duration) || !isTime(playedAt)) return null;
  if (typeof version !== 'string' || !/^[\w.-]{1,20}$/.test(version)) return null;
  if (typeof missed !== 'object' || missed === null || !Object.entries(missed).every(([letter, times]) => /^[a-z]$/.test(letter) && isCount(times))) return null;
  return { id, difficulty: level, score, kills, letters, typos, ...(clean !== undefined && { clean }), typingTime, bestCombo, duration, missed: missed as Record<string, number>, version, playedAt };
}

/** Sum of the combo over so many letters, if not one of them was a mistake. Each may count as `ahead` letters further. */
function combos(letters: number, best: number, ahead = 0): number {
  return SCORE.comboFrom.reduce<number>((sum, from) => (best < from ? sum : sum + Math.min(letters, Math.max(0, letters - Math.max(1, from) + 1 + ahead))), 0);
}

/** No run with these letters, kills and combo can score more. */
export function mostPoints({ letters, bestCombo, kills }: Pick<Run, 'letters' | 'bestCombo' | 'kills'>): number {
  const { masters } = reachedBy(kills);
  const typed = SCORE.letter * combos(letters, bestCombo) + SCORE.wordPerLetter * combos(letters, bestCombo, LONGEST_WORD);
  return typed + (MASTER * masters + DEAREST * (kills - masters)) * SCORE.comboFrom.filter((from) => bestCombo >= from).length;
}

/** Why this run can't have happened, or null if it can. */
export function impossible(run: Run): string | null {
  const { score, kills, letters, typos, typingTime, bestCombo, duration, missed, difficulty } = run;
  if (score === 0) return 'nothing scored';
  if (duration > LONGEST_RUN) return 'too long';
  // Slow motion gives your fingers a little more time than the zombies had.
  if (typingTime > duration * 1.5 + SPARE_SECONDS) return 'more typing time than the run lasted';
  if (letters > (FASTEST * 5 * typingTime) / 60 + SPARE_LETTERS) return 'typed too fast';
  if (run.clean !== undefined && run.clean > letters) return 'more clean letters than letters';
  if (bestCombo > letters) return 'combo longer than the letters typed';
  if (kills > letters) return 'too few letters for the kills';
  const quickest = Math.min(SPAWN.idle, LEAST_INTERVAL / WORD_PACE[difficulty]);
  if (kills * quickest > duration + SPARE_SECONDS) return 'too many kills for the time';
  if (score > mostPoints(run)) return 'score too high';
  if (Object.values(missed).reduce((sum, times) => sum + times, 0) > typos) return 'more missed letters than typos';
  return null;
}
