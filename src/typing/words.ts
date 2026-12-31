import { WORDS_BY_GRADE } from './grades';
import { SENTENCES, THREE_SYLLABLES } from './wordLists';

/** Which words suit: any of these grades, always a short one, one of the longest there are, or one you can type in a moment. */
export type WordSize = 'any' | 'short' | 'longest' | 'quick';

/** Most letters of a quick word, and of a short one. */
const QUICK = 4;
const SHORT = 5;

/** How many of the longest words a Screamer chooses from. */
const LONGEST = 12;

export interface Wish {
  /** From which grade to which, 1 to 10: how hard it may be to type. */
  grades: readonly [number, number];
  /** First letters that are already on screen. */
  blocked: ReadonlySet<string>;
  size?: WordSize;
}

/** Hands out the words of one run. */
export class WordBag {
  private readonly used = new Set<string>();
  private readonly spoken = new Set<number>();
  private readonly called = new Set<string>();

  constructor(private readonly random: () => number) {}

  /**
   * A word whose first letter is not blocked. None comes back before all words of these grades have been used.
   * Returns null when every letter is blocked.
   */
  pick({ grades, blocked, size = 'any' }: Wish): string | null {
    const [from, to] = size === 'short' || size === 'quick' ? [1, 2] : grades;
    const list = WORDS_BY_GRADE.slice(from - 1, to).flat();
    if (list.every((word) => this.used.has(word))) for (const word of list) this.used.delete(word);
    // With a crowd, the letters that are left may all be on screen. Then an easier grade helps out.
    const lists = [list, ...WORDS_BY_GRADE.slice(0, from - 1).reverse()];
    const most = size === 'quick' ? QUICK : size === 'short' ? SHORT : Infinity;
    const free = (words: readonly string[]) => words.filter((word) => !blocked.has(word[0]!) && word.length <= most);
    const fresh = lists.map((words) => free(words).filter((word) => !this.used.has(word))).find((words) => words.length > 0);
    const pool = fresh ?? free(list);
    if (pool.length === 0) return null;
    const word = this.from(size === 'longest' ? [...pool].sort((a, b) => b.length - a.length).slice(0, LONGEST) : pool);
    this.used.add(word);
    return word;
  }

  /** A long word of three syllables. None comes back before all that fit have been used. */
  long(blocked: ReadonlySet<string>): string | null {
    const fits = THREE_SYLLABLES.filter((word) => !blocked.has(word[0]!));
    if (fits.length === 0) return null;
    if (fits.every((word) => this.called.has(word))) for (const word of fits) this.called.delete(word);
    const word = this.from(fits.filter((word) => !this.called.has(word)));
    this.called.add(word);
    return word;
  }

  /** A sentence in four sections, none of which starts with a blocked letter. */
  sentence(blocked: ReadonlySet<string>): readonly string[] | null {
    if (this.spoken.size === SENTENCES.length) this.spoken.clear();
    const fits = SENTENCES.map((_, i) => i).filter((i) => !this.spoken.has(i) && SENTENCES[i]!.every((section) => !blocked.has(section[0]!)));
    if (fits.length === 0) return null;
    const i = this.from(fits);
    this.spoken.add(i);
    return SENTENCES[i]!;
  }

  private from<T>(list: readonly T[]): T {
    return list[Math.floor(this.random() * list.length)]!;
  }
}
