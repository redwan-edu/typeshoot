/** Letters that make up one word when speed is measured. The same everywhere in the world. */
const LETTERS_PER_WORD = 5;

/** How well someone types during one run. */
export class TypingStats {
  correct = 0;
  wrong = 0;
  /** Seconds in which there was something to type. */
  time = 0;
  private readonly missed = new Map<string, number>();

  hit(): void {
    this.correct++;
  }

  /** `wanted` is the letter that should have been typed, if there was one. */
  miss(wanted: string | null): void {
    this.wrong++;
    if (wanted) this.missed.set(wanted, (this.missed.get(wanted) ?? 0) + 1);
  }

  /** Correct letters out of all letters pressed, 0 to 1. */
  get accuracy(): number {
    const all = this.correct + this.wrong;
    return all === 0 ? 0 : this.correct / all;
  }

  /** Words per minute. */
  get speed(): number {
    return this.time === 0 ? 0 : this.correct / LETTERS_PER_WORD / (this.time / 60);
  }

  /** The letters missed most often, worst first. */
  worst(most = 3): { letter: string; times: number }[] {
    return [...this.missed].map(([letter, times]) => ({ letter, times })).sort((a, b) => b.times - a.times || a.letter.localeCompare(b.letter)).slice(0, most);
  }
}
