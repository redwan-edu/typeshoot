import { describe, expect, it } from 'vitest';
import { GRADES, WORDS_BY_GRADE, effort } from '../src/typing/grades';
import { WordBag } from '../src/typing/words';
import { SENTENCES, THREE_SYLLABLES, WORDS_BY_TIER } from '../src/typing/wordLists';
import { seeded } from './bot';

const LENGTHS = [[3, 5], [4, 6], [6, 8], [8, 10], [10, 13], [12, 99]] as const;
const NONE: ReadonlySet<string> = new Set();
const average = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;

describe('the word lists', () => {
  it.each(WORDS_BY_TIER.map((list, tier) => [tier + 1, list] as const))('tier %i has at least 300 clean words of the right length', (tier, list) => {
    const [short, long] = LENGTHS[tier - 1]!;
    expect(list.length).toBeGreaterThanOrEqual(300);
    expect(new Set(list).size).toBe(list.length);
    for (const word of list) {
      expect(word).toMatch(/^[a-z]+$/);
      expect(word.length, word).toBeGreaterThanOrEqual(short);
      expect(word.length, word).toBeLessThanOrEqual(long);
    }
    // Ten zombies, six heads and a canister at once must never run out of first letters.
    expect(new Set(list.map((word) => word[0])).size).toBeGreaterThanOrEqual(22);
  });

  it('are sorted by how hard they are to type, from their length and from which keys follow each other', () => {
    // The same length, but one finger does all the work, or the hands take turns.
    expect(effort('decade')).toBeGreaterThan(effort('island'));
    expect(effort('quiz')).toBeGreaterThan(effort('hall'));
    expect(effort('bottle')).toBeLessThan(effort('bottles'));
    // The same key twice is easy, a jump over a row with one finger is not.
    expect(effort('ll') - effort('l')).toBeLessThan(1);
    expect(effort('ce') - effort('c')).toBeGreaterThan(effort('de') - effort('d'));
    expect(WORDS_BY_GRADE).toHaveLength(GRADES);
    const all = WORDS_BY_GRADE.flat();
    expect(new Set(all)).toEqual(new Set(WORDS_BY_TIER.flat()));
    expect(new Set(all).size).toBe(all.length);
    WORDS_BY_GRADE.forEach((list, i) => {
      expect(list.length).toBeGreaterThan(250);
      // The Hive alone needs ten words that begin with different letters.
      expect(new Set(list.map((word) => word[0])).size, `grade ${i + 1}`).toBeGreaterThanOrEqual(22);
      if (i === 0) return;
      expect(Math.min(...list.map(effort))).toBeGreaterThanOrEqual(Math.max(...WORDS_BY_GRADE[i - 1]!.map(effort)));
      expect(average(list.map((word) => word.length))).toBeGreaterThan(average(WORDS_BY_GRADE[i - 1]!.map((word) => word.length)));
    });
  });

  it('has long words of three syllables for the shield against the lamp', () => {
    // Groups of vowels, without an e at the end that nobody hears.
    const syllables = (word: string) => word.replace(/^y/, '').replace(/([^e])e$/, '$1').match(/[aeiouy]+/g)!.length;
    expect(new Set(THREE_SYLLABLES).size).toBe(THREE_SYLLABLES.length);
    for (const word of THREE_SYLLABLES) {
      expect(word).toMatch(/^[a-z]+$/);
      expect(word.length, word).toBeGreaterThanOrEqual(8);
      expect(word.length, word).toBeLessThanOrEqual(12);
      expect(syllables(word), word).toBe(3);
    }
    expect(new Set(THREE_SYLLABLES.map((word) => word[0])).size).toBe(26);
  });

  it('has sentences in four sections that are letters and single spaces', () => {
    expect(SENTENCES.length).toBeGreaterThan(12);
    for (const sentence of SENTENCES) for (const section of sentence) expect(section).toMatch(/^[a-z]+( [a-z]+)*$/);
  });
});

describe('picking a word', () => {
  it('never starts with a blocked letter, and gives up only when every letter is blocked', () => {
    const bag = new WordBag(seeded(1));
    const blocked = new Set('abcdefghijklmnop');
    for (let i = 0; i < 60; i++) expect(blocked.has(bag.pick({ grades: [1, 1], blocked })![0]!)).toBe(false);
    expect(bag.pick({ grades: [1, 1], blocked: new Set('abcdefghijklmnopqrstuvwxyz') })).toBeNull();
  });

  it.each([[1, 1], [3, 4], [9, 10]] as const)('uses every word of grades %i to %i once before any of them comes back', (from, to) => {
    const bag = new WordBag(seeded(2));
    const list = WORDS_BY_GRADE.slice(from - 1, to).flat();
    const seen = list.map(() => bag.pick({ grades: [from, to], blocked: NONE })!);
    expect(new Set(seen)).toEqual(new Set(list));
    expect(list).toContain(bag.pick({ grades: [from, to], blocked: NONE }));
  });

  it('gives Runners short words in every level, and Screamers some of the longest', () => {
    const bag = new WordBag(seeded(3));
    for (const grade of [2, 6, 10] as const) {
      const lengths = WORDS_BY_GRADE[grade - 1]!.map((word) => word.length).sort((a, b) => b - a);
      for (let i = 0; i < 12; i++) {
        expect(bag.pick({ grades: [grade, grade], blocked: NONE, size: 'short' })!.length).toBeLessThanOrEqual(5);
        expect(bag.pick({ grades: [grade, grade], blocked: NONE, size: 'longest' })!.length).toBeGreaterThanOrEqual(lengths[24]!);
      }
    }
  });

  it('only picks a sentence that fits, and none twice until all have been used', () => {
    const bag = new WordBag(seeded(5));
    const blocked = new Set('ta');
    const first = bag.sentence(blocked)!;
    expect(first.some((section) => blocked.has(section[0]!))).toBe(false);
    const rest = SENTENCES.slice(1).map(() => bag.sentence(NONE)!.join(' '));
    expect(new Set([...rest, first.join(' ')]).size).toBe(SENTENCES.length);
  });
});
