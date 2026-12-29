import { describe, expect, it } from 'vitest';
import { WordBag, awkwardness } from '../src/typing/words';
import { SENTENCES, WORDS_BY_TIER } from '../src/typing/wordLists';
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

  it('has sentences in four sections that are letters and single spaces', () => {
    expect(SENTENCES.length).toBeGreaterThan(12);
    for (const sentence of SENTENCES) for (const section of sentence) expect(section).toMatch(/^[a-z]+( [a-z]+)*$/);
  });
});

describe('picking a word', () => {
  it('never starts with a blocked letter, and gives up only when every letter is blocked', () => {
    const bag = new WordBag(seeded(1));
    const blocked = new Set('abcdefghijklmnop');
    for (let i = 0; i < 60; i++) expect(blocked.has(bag.pick({ tier: 0, blocked })![0]!)).toBe(false);
    expect(bag.pick({ tier: 0, blocked: new Set('abcdefghijklmnopqrstuvwxyz') })).toBeNull();
  });

  it.each([0, 2, 5])('uses every word of tier %i once before any of them comes back', (tier) => {
    const bag = new WordBag(seeded(2));
    const list = WORDS_BY_TIER[tier]!;
    const seen = list.map(() => bag.pick({ tier, blocked: NONE, draws: 3 })!);
    expect(new Set(seen)).toEqual(new Set(list));
    expect(list).toContain(bag.pick({ tier, blocked: NONE }));
  });

  it('gives Runners short words in every tier, and Screamers some of the longest', () => {
    const bag = new WordBag(seeded(3));
    for (const tier of [1, 3, 5]) {
      const lengths = WORDS_BY_TIER[tier]!.map((word) => word.length).sort((a, b) => b - a);
      for (let i = 0; i < 12; i++) {
        expect(bag.pick({ tier, blocked: NONE, size: 'short' })!.length).toBeLessThanOrEqual(5);
        expect(bag.pick({ tier, blocked: NONE, size: 'longest' })!.length).toBeGreaterThanOrEqual(lengths[24]!);
      }
    }
  });

  it('favours awkward words when it draws more often', () => {
    expect(awkwardness('quizzed')).toBeGreaterThan(awkwardness('handle'));
    const pick = (draws: number) => {
      const bag = new WordBag(seeded(4));
      return average(Array.from({ length: 80 }, () => awkwardness(bag.pick({ tier: 4, blocked: NONE, draws })!)));
    };
    expect(pick(3)).toBeGreaterThan(pick(1) * 1.3);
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
