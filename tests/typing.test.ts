import { describe, expect, it } from 'vitest';
import { STRIKES } from '../src/config/tuning';
import { Simulation, makeZombie } from '../src/core/simulation';
import { areNeighbours, typingReport } from '../src/score/typingReport';
import { TypingStats } from '../src/score/typingStats';
import { STEP, seeded } from './bot';

/** Types words with a fixed time between the keys. Upper case letters are wrong keys. A space is a pause of one second. */
function typed(...what: { word: string; keys: string; gap?: number; first?: number }[]): TypingStats {
  const stats = new TypingStats();
  for (const { word: text, keys, gap = 0.2, first = 0.5 } of what) {
    const word = { text };
    let place = 0;
    [...keys].forEach((key, i) => {
      stats.pass(key === ' ' ? 1 : i === 0 ? first : gap, true);
      if (key === ' ') return;
      if (key === key.toUpperCase()) stats.miss(word, place, key.toLowerCase());
      else stats.hit(word, place++);
    });
  }
  return stats;
}
const about = (report: ReturnType<typeof typingReport>, letter: string) => report.letters.find((l) => l.letter === letter)!;

describe('the speeds', () => {
  it('counts right letters, all keys, and only what is inside a word', () => {
    // 0.5 + 9 x 0.2 seconds for each of them, with one wrong key: 9 right letters.
    const report = typingReport(typed({ word: 'subterran', keys: 'subtErran'.replace('E', 'Xe') }, { word: 'graveyard', keys: 'gravEyard'.replace('E', 'Xe') }));
    const seconds = 2 * (0.5 + 9 * 0.2);
    expect(report.right).toBe(18);
    expect(report.wrong).toBe(2);
    expect(report.speed).toBeCloseTo(18 / 5 / (seconds / 60), 5);
    expect(report.raw).toBeCloseTo(20 / 5 / (seconds / 60), 5);
    // Five letters a second are 60 words per minute.
    expect(report.flowing).toBeCloseTo(60, 5);
    expect(report.accuracy).toBeCloseTo(0.9, 5);
    expect(report.finding).toBeCloseTo(0.5, 5);
  });

  it('leaves out the time in which there was nothing to type', () => {
    const stats = typed({ word: 'dark', keys: 'dark' });
    const before = typingReport(stats).speed;
    stats.pass(60, false);
    expect(typingReport(stats).speed).toBe(before);
    expect(typingReport(stats).lasted).toBeCloseTo(61.1, 5);
  });

  it('finds your best ten seconds', () => {
    const slow = Array.from({ length: 10 }, () => ({ word: 'abcdefghij', keys: 'abcdefghij', gap: 0.4, first: 0.4 }));
    const fast = Array.from({ length: 12 }, () => ({ word: 'abcdefghij', keys: 'abcdefghij', gap: 0.1, first: 0.1 }));
    const { best, speed } = typingReport(typed(...slow, ...fast, ...slow));
    // Ten letters a second are 120 words per minute.
    expect(best).toBeGreaterThan(119);
    expect(best).toBeLessThan(123);
    expect(speed).toBeLessThan(60);
  });

  it('knows an even rhythm from an uneven one', () => {
    const even = typed({ word: 'abcdefghij', keys: 'abcdefghij' });
    expect(typingReport(even).evenness).toBeCloseTo(1, 5);
    const uneven = new TypingStats();
    const word = { text: 'abcdefghij' };
    [...word.text].forEach((_, i) => (uneven.pass(i % 2 ? 0.08 : 0.5, true), uneven.hit(word, i)));
    expect(typingReport(uneven).evenness).toBeLessThan(0.5);
  });

  it('measures to the millisecond, however slow the pictures are', () => {
    const stats = new TypingStats();
    const word = { text: 'abcdef' };
    // Ten pictures a second, and a key every 130 milliseconds.
    let next = 0;
    for (let frame = 0; frame < 9; frame++) {
      while (next < 6 && next * 0.13 < (frame + 1) * 0.1) stats.hit(word, next, next++ * 0.13 - frame * 0.1);
      stats.pass(0.1, true);
    }
    expect(typingReport(stats).flowing).toBeCloseTo(12 / 0.13, 5);
    expect(typingReport(stats).evenness).toBeCloseTo(1, 5);
  });
});

describe('mistakes', () => {
  it('tells what kind of slip each one was', () => {
    const { mistakes } = typingReport(typed({ word: 'grave', keys: 'gTrRaCvQe' }));
    // T is next to R; R is what came just before; C is next to V; and Q has nothing to do with E.
    expect(mistakes.slips).toEqual({ neighbour: 2, twice: 1, ahead: 0, other: 1 });
    expect(typingReport(typed({ word: 'grave', keys: 'gArave' })).mistakes.slips.ahead).toBe(1);
  });

  it('counts how you put them right, and how long that took', () => {
    const { mistakes } = typingReport(typed({ word: 'grave', keys: 'gTraXXXve' }, { word: 'dust', keys: 'duX' }));
    expect(mistakes.places).toBe(3);
    expect(mistakes.corrected).toBe(2);
    expect(mistakes.atOnce).toBe(1);
    // One key later and three keys later.
    expect(mistakes.seconds).toBeCloseTo((0.2 + 0.6) / 2, 5);
  });

  it('says for each letter how often it went wrong, and what you pressed instead', () => {
    const report = typingReport(typed({ word: 'error', keys: 'eTrTTrKorr'.slice(0, 9) }, { word: 'rat', keys: 'rat' }));
    expect(report.letters[0]).toMatchObject({ letter: 'r', wrong: 3, instead: [{ letter: 't', times: 3 }] });
    expect(about(report, 'r').times).toBe(7);
    expect(about(report, 'o')).toMatchObject({ times: 2, wrong: 1 });
    expect(about(report, 'a')).toMatchObject({ times: 1, wrong: 0, instead: [] });
    expect(about(report, 'a').seconds).toBeCloseTo(0.2, 5);
    expect(report.hands.left).toBeCloseTo(7 / 10, 5);
    expect(report.hands.right).toBeCloseTo(1 / 2, 5);
  });

  it('counts keys that belong to no word apart from the letters', () => {
    const stats = typed({ word: 'dark', keys: 'dark' });
    stats.pass(1, true);
    stats.miss(null, 0, 'q');
    const report = typingReport(stats);
    expect(report.stray).toBe(1);
    expect(report.wrong).toBe(1);
    expect(report.mistakes.places).toBe(0);
    expect(report.letters.every((l) => l.wrong === 0)).toBe(true);
  });

  it('knows which keys lie next to each other', () => {
    for (const [a, b] of ['re', 'gh', 'ds', 'ju', 'cx', 'fv', 'az']) expect(areNeighbours(a!, b!)).toBe(true);
    for (const [a, b] of ['qp', 'ee', 'tb', 'sh']) expect(areNeighbours(a!, b!)).toBe(false);
  });
});

describe('words', () => {
  it('sorts them into finished, clean, mistyped and missed', () => {
    const { words } = typingReport(typed({ word: 'grave', keys: 'gTraXXve' }, { word: 'dark', keys: 'dark', gap: 0.1 }, { word: 'tunnel', keys: 'tunnel', gap: 0.4 }, { word: 'subway', keys: 'sub' }));
    expect(words.finished).toBe(3);
    expect(words.clean).toBe(2);
    expect(words.stumbled).toEqual([{ text: 'grave', wrong: [1, 3], keys: 3 }]);
    expect(words.missed).toEqual([{ text: 'subway', done: 3, why: 'dropped', times: 1 }]);
    expect(words.fastest).toMatchObject({ text: 'dark' });
    expect(words.fastest!.speed).toBeCloseTo(120, 3);
    expect(words.slowest).toMatchObject({ text: 'tunnel' });
  });

  it('says why you missed a word', () => {
    const sim = new Simulation(seeded(3));
    sim.spawningOff = true;
    sim.zombies = [makeZombie({ id: 1, kind: 'walker', word: 'claws', distance: 0.7 }), makeZombie({ id: 2, kind: 'spitter', word: 'vomit', distance: 12, x: 1, attackIn: 3 })];
    [...'cl'].forEach((c) => sim.typeLetter(c));
    while (!sim.dead) sim.update(STEP);
    const { missed } = typingReport(sim.typing).words;
    expect(missed.reduce((sum, m) => sum + m.times, 0)).toBe(STRIKES.max);
    expect(missed.find((m) => m.why === 'hit')).toMatchObject({ text: 'claws', done: 2 });
    expect(missed.some((m) => m.why === 'shield')).toBe(true);
  });

  it('does not blame you for a word that something else took away', () => {
    const sim = new Simulation(seeded(3));
    sim.spawningOff = true;
    sim.zombies = [makeZombie({ id: 1, kind: 'walker', word: 'claws', distance: 9 }), makeZombie({ id: 2, kind: 'bloater', word: 'boom', distance: 9, x: 1 })];
    [...'cla'].forEach((c) => sim.typeLetter(c));
    sim.releaseTarget();
    [...'boom'].forEach((c) => (sim.update(STEP), sim.typeLetter(c)));
    expect(sim.kills).toBe(2);
    expect(typingReport(sim.typing).words.missed).toEqual([]);
  });
});

describe('the curve', () => {
  it('follows your speed, and has a gap where there was nothing to type', () => {
    const stats = new TypingStats();
    const write = (gap: number, letters: number) => {
      const word = { text: 'a'.repeat(letters) };
      for (let i = 0; i < letters; i++) (stats.pass(gap, true), stats.hit(word, i));
    };
    write(0.1, 300);
    for (let i = 0; i < 300; i++) stats.pass(0.1, false);
    write(0.2, 150);
    const { curve, lasted } = typingReport(stats);
    expect(lasted).toBeCloseTo(90, 5);
    const at = (t: number) => curve.reduce((best, p) => (Math.abs(p.at - t) < Math.abs(best.at - t) ? p : best)).speed;
    expect(at(15)! / 120).toBeCloseTo(1, 1);
    expect(at(45)).toBeNull();
    expect(at(75)! / 60).toBeCloseTo(1, 1);
    expect(curve.at(-1)!.at).toBeCloseTo(90, 5);
  });

  it('says nothing about a run without a single key', () => {
    const report = typingReport(new TypingStats());
    expect(report).toMatchObject({ speed: 0, raw: 0, best: 0, flowing: 0, accuracy: 0, evenness: 0, finding: null, curve: [], letters: [] });
    expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity/);
  });
});
