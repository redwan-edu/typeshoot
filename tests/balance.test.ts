import { describe, expect, it } from 'vitest';
import { SPAWN } from '../src/config/tuning';
import { Simulation } from '../src/core/simulation';
import { Bot, STEP, seeded, watch } from './bot';

it('never shows two words with the same first letter, nor more than ten zombies, in 500 kills', () => {
  const texts: string[] = [];
  const known = new Set<object>();
  const { sim } = watch(7, 500, (s) => {
    const words = [...s.zombies.flatMap((z) => z.words), ...(s.canister ? [s.canister.word] : [])];
    if (new Set(words.map((w) => w.text[0])).size < words.length) expect.fail(words.map((w) => w.text).join(', '));
    expect(s.zombies.length).toBeLessThanOrEqual(SPAWN.maxZombies);
    for (const word of words) if (!known.has(word)) known.add(word), texts.push(word.text);
  });
  expect(sim.kills).toBeGreaterThanOrEqual(500);
  // Far fewer words than the lists hold, so none came back.
  expect(new Set(texts).size).toBe(texts.length);
}, 30000);

describe('a whole run', () => {
  const play = (seed: number, wpm: number) => {
    const sim = new Simulation(seeded(seed * 7919));
    const bot = new Bot(sim, seeded(seed * 104729), { wpm });
    while (!sim.dead && sim.time < 1500) {
      bot.play();
      sim.update(STEP);
    }
    return sim;
  };
  const middle = (list: number[]) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

  it('ends in death, and usually in tier 3 or 4 for someone who types 40 words a minute', () => {
    const runs = Array.from({ length: 15 }, (_, i) => play(i + 1, 40));
    expect(runs.every((sim) => sim.dead)).toBe(true);
    const tiers = runs.map((sim) => sim.tier + 1);
    expect(tiers.filter((tier) => tier === 3 || tier === 4).length).toBeGreaterThan(runs.length / 2);
    const minutes = middle(runs.map((sim) => sim.time / 60));
    expect(minutes).toBeGreaterThan(3);
    expect(minutes).toBeLessThan(8);
  }, 30000);

  it('gets further the faster you type', () => {
    const reached = [15, 30, 50, 80].map((wpm) => middle([1, 2, 3].map((seed) => play(seed, wpm).kills)));
    expect(reached).toEqual([...reached].sort((a, b) => a - b));
    expect(reached[0]).toBeGreaterThan(12);
    expect(reached[3]).toBeGreaterThan(110);
  }, 30000);
});
