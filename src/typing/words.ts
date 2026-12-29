import { SENTENCES, WORDS_BY_TIER } from './wordLists';

/** Which words suit a zombie: any of its tier, always a short one, or one of the longest in the tier. */
export type WordSize = 'any' | 'short' | 'longest';

/** How many of the longest words a Screamer chooses from. */
const LONGEST = 12;

/** The finger of each key, from the left little finger to the right one. */
const FINGER: Record<string, number> = {};
['qaz', 'wsx', 'edc', 'rfvtgb', 'yhnujm', 'ik', 'ol', 'p'].forEach((keys, finger) => [...keys].forEach((key) => (FINGER[key] = finger)));
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const rowOf = (key: string) => ROWS.findIndex((row) => row.includes(key));

/** How awkward a word is to type, 0 for the smoothest: one finger that has to jump between keys, and rare letters. */
export function awkwardness(word: string): number {
  let sum = 0;
  for (let i = 0; i < word.length; i++) {
    const [key, before] = [word[i]!, word[i - 1]];
    if ('qzxjp'.includes(key)) sum += 1;
    if (!before || before === key || FINGER[before] !== FINGER[key]) continue;
    sum += Math.abs(rowOf(before) - rowOf(key)) > 1 ? 2 : 1;
  }
  return sum / word.length;
}

export interface Wish {
  /** Counts from 0. */
  tier: number;
  /** First letters that are already on screen. */
  blocked: ReadonlySet<string>;
  size?: WordSize;
  /** Draws this many words and keeps the most awkward one. */
  draws?: number;
}

/** Hands out the words of one run. */
export class WordBag {
  private readonly used = new Set<string>();
  private readonly spoken = new Set<number>();

  constructor(private readonly random: () => number) {}

  /**
   * A word whose first letter is not blocked. None comes back before the tier's list has run out.
   * Returns null when every letter is blocked.
   */
  pick({ tier, blocked, size = 'any', draws = 1 }: Wish): string | null {
    const wanted = size === 'short' ? 0 : Math.min(tier, WORDS_BY_TIER.length - 1);
    const list = WORDS_BY_TIER[wanted]!;
    if (list.every((word) => this.used.has(word))) for (const word of list) this.used.delete(word);
    // Late in a very long run, the letters that are left may all be on screen. Then an easier tier helps out.
    const lists = [list, ...WORDS_BY_TIER.slice(0, wanted).reverse()];
    const free = (words: readonly string[]) => words.filter((word) => !blocked.has(word[0]!));
    const fresh = lists.map((words) => free(words).filter((word) => !this.used.has(word))).find((words) => words.length > 0);
    const pool = fresh ?? free(list);
    if (pool.length === 0) return null;
    const choice = size === 'longest' ? [...pool].sort((a, b) => b.length - a.length).slice(0, LONGEST) : pool;
    let word = this.from(choice);
    for (let i = 1; i < draws; i++) {
      const other = this.from(choice);
      if (awkwardness(other) > awkwardness(word)) word = other;
    }
    this.used.add(word);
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
