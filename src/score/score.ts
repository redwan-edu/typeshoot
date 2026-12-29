import { SCORE, type ZombieKind } from '../config/tuning';

/** Points and combo of one run. */
export class Score {
  points = 0;
  /** Correct letters since the last typo. */
  streak = 0;
  bestStreak = 0;

  /** 1 to 5. Every point earned is multiplied by it. */
  get combo(): number {
    return SCORE.comboFrom.filter((from) => this.streak >= from).length;
  }

  /** How far along the way to the next combo level, 0 to 1. */
  get comboProgress(): number {
    const from = SCORE.comboFrom[this.combo - 1]!;
    const next = SCORE.comboFrom[this.combo];
    return next === undefined ? 1 : (this.streak - from) / (next - from);
  }

  letter(): void {
    this.streak++;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    this.points += SCORE.letter * this.combo;
  }

  /** A word is finished. */
  word(letters: number): void {
    this.points += SCORE.wordPerLetter * letters * this.combo;
  }

  kill(kind: ZombieKind): void {
    this.points += SCORE.kill[kind] * this.combo;
  }

  typo(): void {
    this.streak = 0;
  }
}
