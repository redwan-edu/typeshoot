import { describe, expect, it, vi } from 'vitest';
import { LONGEST_WORD, impossible, mostPoints, readRun } from '../server/rules';
import { reachedBy } from '../src/config/levels';
import { acceptNickname } from '../server/names';
import { DIFFICULTIES } from '../src/config/tuning';
import { Simulation } from '../src/core/simulation';
import { takeDown } from '../src/data/record';
import { asCode, fromCode, isKey, newKey, tidyNickname } from '../src/data/protocol';
import { Bot, STEP, seeded, type Skill } from './bot';
import { aRun } from './server';

vi.setConfig({ testTimeout: 60_000 });

function play(seed: number, skill: Skill, difficulty: (typeof DIFFICULTIES)[number], most = 600) {
  const sim = new Simulation(seeded(seed * 7919), { difficulty });
  const bot = new Bot(sim, seeded(seed * 31), skill);
  let longest = 0;
  while (!sim.dead && sim.time < most) {
    bot.play();
    sim.update(STEP * sim.pace, STEP);
    for (const { word } of sim.targets()) longest = Math.max(longest, word.text.length);
    sim.takeEvents();
  }
  return { sim, longest };
}

describe('real runs', () => {
  const players: Record<string, Skill> = {
    beginner: { wpm: 25, accuracy: 0.85 },
    average: { wpm: 45 },
    fast: { wpm: 100, accuracy: 0.97 },
    champion: { wpm: 220, accuracy: 0.995, look: 0.12, clumsy: 0 },
    'someone without a single mistake': { wpm: 260, accuracy: 1, look: 0.05, clumsy: 0 },
  };
  for (const [name, skill] of Object.entries(players)) {
    it(`of a ${name} are always believed`, () => {
      for (const difficulty of DIFFICULTIES) {
        for (let seed = 1; seed <= 3; seed++) {
          const { sim, longest } = play(seed, skill, difficulty);
          const run = takeDown(sim);
          if (!run) continue;
          expect(readRun(JSON.parse(JSON.stringify(run)))).toEqual(run);
          expect([difficulty, seed, impossible(run)]).toEqual([difficulty, seed, null]);
          const { killed, total } = sim.progress;
          expect(reachedBy(run.kills).level).toBe(killed === total ? sim.level + 1 : sim.level);
          expect(longest).toBeLessThanOrEqual(LONGEST_WORD);
        }
      }
    });
  }

  it('are not taken down when developer options helped, or when nothing was hit', () => {
    const { sim } = play(1, players.fast!, 'normal', 40);
    expect(takeDown(sim)).not.toBeNull();
    for (const help of [{ damageOff: true }, { spawningOff: true }, { skipped: true }]) {
      expect(takeDown(Object.assign(Object.create(sim) as Simulation, help))).toBeNull();
    }
    expect(takeDown(new Simulation(seeded(1)))).toBeNull();
  });
});

describe('impossible runs', () => {
  it('starts from one that is possible', () => expect(impossible(aRun())).toBeNull());

  it.each([
    ['a score far too high for the letters and kills', { score: 90_000 }, 'score too high'],
    ['a score one step above the most there can be', { score: mostPoints(aRun()) + 5 }, 'score too high'],
    ['the full combo without the letters for it', { score: 20_000, bestCombo: 10 }, 'score too high'],
    ['too many kills for the time', { kills: 230, letters: 900 , typingTime: 118 }, 'too many kills for the time'],
    ['kills without typing', { kills: 60, letters: 40, bestCombo: 40 }, 'too few letters for the kills'],
    ['typing at 600 words per minute', { letters: 5000 }, 'typed too fast'],
    ['a combo longer than everything typed', { bestCombo: 241 }, 'combo longer than the letters typed'],
    ['typing for longer than the run', { typingTime: 400 }, 'more typing time than the run lasted'],
    ['a run of a whole day', { duration: 86_400 }, 'too long'],
    ['more missed letters than typos', { typos: 3 }, 'more missed letters than typos'],
    ['nothing at all', { score: 0 }, 'nothing scored'],
  ])('%s', (_, changes, reason) => expect(impossible(aRun(changes))).toBe(reason));

  it.each([
    ['no object', 'hello'],
    ['nothing', null],
    ['a made-up ID', { ...aRun(), id: '1' }],
    ['an unknown difficulty', { ...aRun(), difficulty: 'nightmare' }],
    ['a score in text', { ...aRun(), score: '9000' }],
    ['a broken number', { ...aRun(), score: 10.5 }],
    ['a negative number', { ...aRun(), kills: -1 }],
    ['a number no database can hold', { ...aRun(), score: 1e12 }],
    ['endless time', { ...aRun(), duration: Infinity }],
    ['missed letters that are none', { ...aRun(), missed: { '<b>': 1 } }],
    ['a version with something else in it', { ...aRun(), version: 'x; drop table runs' }],
  ])('not even readable: %s', (_, sent) => expect(readRun(sent)).toBeNull());
});

describe('nicknames', () => {
  it.each(['Redwan', 'Bob', 'রেদওয়ান', 'Łukasz_99', 'Ana Maria', 'Nazir', 'Scunthorpe', 'Miss Hit', 'J. Doe'])('%s is fine', (name) => expect(acceptNickname(name)).toBe(name));
  it.each(['ab', 'x'.repeat(17), '12345', '<script>', 'a\u202Ebcd', 'fuck you', 'sh1thead', 'f_u_c_k', 'nazi', 'Hitler88', '   '])('%s is not', (name) => expect(acceptNickname(name)).toBeNull());
  it('loses needless spaces', () => expect(tidyNickname('  Red   wan ')).toBe('Red wan'));
});

describe('transfer codes', () => {
  it('can be written down and typed in again', () => {
    for (let i = 0; i < 200; i++) {
      const key = newKey();
      expect(isKey(key)).toBe(true);
      expect(asCode(key)).toMatch(/^(\w{5}-){3}\w{5}$/);
      expect(fromCode(` ${asCode(key).toLowerCase().replaceAll('-', ' ')} `)).toBe(key);
      expect(fromCode(asCode(key).replaceAll('0', 'O').replaceAll('1', 'l'))).toBe(key);
    }
    expect(new Set(Array.from({ length: 500 }, newKey)).size).toBe(500);
  });
  it('are refused when something is missing', () => {
    expect(fromCode('')).toBeNull();
    expect(fromCode(asCode(newKey()).slice(0, -1))).toBeNull();
    expect(fromCode('UUUUU-UUUUU-UUUUU-UUUUU')).toBeNull();
  });
});
