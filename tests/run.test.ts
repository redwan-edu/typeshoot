import { describe, expect, it, vi } from 'vitest';
import { BREAK, countOf, levelOf, reachedBy } from '../src/config/levels';
import { DIFFICULTIES, FIRST_MEETING, HIVE, MASTERS, POWERS, STRIKES, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { intervalIn } from '../src/core/arrivals';
import { WORDS_BY_GRADE } from '../src/typing/grades';
import { Simulation, makeZombie, wordsLeft, type GameEvent } from '../src/core/simulation';
import { readBests } from '../src/score/bestScore';
import { STEP, seeded, watch } from './bot';

// Whole runs are played here, which takes a while on a busy computer.
vi.setConfig({ testTimeout: 30_000 });

type About = Partial<Parameters<typeof makeZombie>[0]>;
type Of<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>;

function withZombies(...list: About[]): Simulation {
  const sim = new Simulation(seeded(1));
  sim.spawningOff = true;
  // Reloading has its own tests.
  sim.guns.rounds.sniper = 1000;
  sim.zombies = list.map((z, i) => makeZombie({ id: 100 + i, kind: 'walker', word: 'dark', distance: 10, attackIn: 99, ...z }));
  return sim;
}
/** Types text as you would, spaces included. */
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));
const pass = (sim: Simulation, seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds && !sim.dead; t += STEP) {
    sim.update(STEP);
    each?.();
  }
};
const events = <T extends GameEvent['type']>(sim: Simulation, what: T) => sim.takeEvents().filter((e): e is Of<T> => e.type === what);
const finish = (sim: Simulation, id: number) => type(sim, sim.zombies.find((z) => z.id === id)!.words[0]!.text);

/** Starts in this level, and nothing can hurt you. */
function inLevel(level: number, seed = 1): Simulation {
  const sim = new Simulation(seeded(seed));
  sim.skipTo(level);
  sim.damageOff = true;
  return sim;
}

describe('levels', () => {
  it('bring more zombies, harder words and less time from one to the next', () => {
    expect(levelOf(1)).toMatchObject({ grades: [1, 1], masters: [] });
    for (let n = 2; n <= 40; n++) {
      const [before, now] = [levelOf(n - 1), levelOf(n)];
      expect(now.zombies, `level ${n}`).toBeGreaterThan(before.zombies);
      expect(now.crowd).toBeGreaterThanOrEqual(before.crowd);
      expect(now.interval).toBeLessThanOrEqual(before.interval);
      expect(now.grades[0] + now.grades[1]).toBeGreaterThanOrEqual(before.grades[0] + before.grades[1]);
      if (n <= 10) expect(now.grades[1] + now.grades[0]).toBeGreaterThan(before.grades[0] + before.grades[1]);
    }
  });

  it('end with one tall master in level 3, two in level 4, the round one in level 5, and more and more of both after that', () => {
    expect([1, 2, 3, 4, 5].map((n) => levelOf(n).masters)).toEqual([[], [], ['conductor'], ['conductor', 'conductor'], ['hive']]);
    let before = 1;
    for (let n = 6; n <= 13; n++) {
      const { masters } = levelOf(n);
      expect(new Set(masters)).toEqual(new Set(['conductor', 'hive']));
      expect(masters.length).toBeGreaterThanOrEqual(before);
      before = masters.length;
    }
    expect([6, 7, 9, 10, 11].map((n) => levelOf(n).masters.length)).toEqual([2, 3, 4, 5, 6]);
  });

  it('are 25% slower on Easy and 25% faster on Hard', () => {
    const [easy, normal, hard] = DIFFICULTIES.map((d) => 1 / intervalIn(2, d));
    expect(easy! / normal!).toBeCloseTo(0.75);
    expect(hard! / normal!).toBeCloseTo(1.25);
  });

  it('are cleared when everyone is dead, and the next one begins after a short break in which nobody comes', () => {
    const happened: { what: string; level: number; time: number; kills: number }[] = [];
    let since = Infinity;
    const { sim } = watch(3, 60, (s) => {
      for (const e of s.takeEvents()) if (e.type === 'level' || e.type === 'cleared') happened.push({ what: e.type, level: e.level, time: s.time, kills: s.kills });
      const last = happened.at(-1);
      since = last?.what === 'cleared' ? s.time - last.time : Infinity;
      if (since < Infinity) expect(s.zombies.length).toBe(0);
      const { killed, total } = s.progress;
      expect(killed).toBe(s.kills - happened.filter((h) => h.what === 'cleared' && h.level < s.level).reduce((sum, h) => sum + countOf(levelOf(h.level)), 0));
      expect(killed).toBeLessThanOrEqual(total);
    });
    expect(happened.slice(0, 7).map(({ what, level }) => `${what} ${level}`)).toEqual(['level 1', 'cleared 1', 'level 2', 'cleared 2', 'level 3', 'cleared 3', 'level 4']);
    expect(sim.cleared).toBe(sim.level - 1);
    let sum = 0;
    for (const [i, { what, level, time, kills }] of happened.entries()) {
      if (what === 'cleared') expect(kills).toBe((sum += countOf(levelOf(level))));
      else if (i > 0) expect(time - happened[i - 1]!.time).toBeCloseTo(BREAK.lasts, 1);
    }
  });

  it('can be told from the kills alone, which is all the leaderboard gets to know', () => {
    expect([0, 7, 8, 19, 20, 34, 35, 52, 53].map((kills) => reachedBy(kills).level)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5]);
    expect(reachedBy(35).masters).toBe(1);
    expect(reachedBy(53).masters).toBe(3);
  });

  it('use words of their own grades', () => {
    for (const level of [1, 2, 5, 9]) {
      const sim = inLevel(level, level);
      const [from, to] = levelOf(level).grades;
      const fits = new Set(WORDS_BY_GRADE.slice(from - 1, to).flat());
      const seen = new Set<string>();
      pass(sim, 60, () => {
        for (const z of sim.zombies) if (z.kind === 'walker') seen.add(z.words[0]!.text);
        if (sim.zombies.length > 3) sim.zombies.shift();
      });
      expect(seen.size).toBeGreaterThan(2);
      for (const word of seen) expect(fits.has(word), `${word} in level ${level}`).toBe(true);
    }
  });

  it('never put more regular zombies on the platform than they allow', () => {
    for (const level of [1, 2, 4]) {
      const sim = inLevel(level);
      let most = 0;
      pass(sim, 60, () => {
        most = Math.max(most, sim.zombies.length);
        // Nobody gets to you: after every strike they would hold back for a moment.
        for (const z of sim.zombies) z.distance = Math.max(z.distance, 9);
      });
      expect(most).toBe(levelOf(level).crowd);
    }
  });

  it('bring words at their own pace, and count every word of a zombie', () => {
    const sim = inLevel(1, 3);
    const list: number[] = [];
    let last = 0;
    pass(sim, 24, () => {
      for (const z of sim.zombies) if (z.id > last) list.push(sim.time), (last = z.id);
      if (sim.zombies.length > 2) sim.zombies.shift();
    });
    expect(list.length).toBeGreaterThan(4);
    for (let i = 1; i < list.length; i++) expect(list[i]! - list[i - 1]!).toBeCloseTo(levelOf(1).interval, 1);
    sim.spawn('brute', 'tunnel');
    expect(wordsLeft(sim.zombies.at(-1)!)).toBe(3);
  });
});

describe('who arrives', () => {
  it('lets every type out of the tunnel alone the first time, and never before its own level', () => {
    for (const seed of [1, 2, 3]) {
      const { seen } = watch(seed, 125);
      const kinds = Object.keys(ZOMBIES).filter((k) => !ZOMBIES[k as ZombieKind].master) as ZombieKind[];
      for (const kind of kinds) {
        const i = seen.findIndex((s) => s.kind === kind);
        expect(i, kind).toBeGreaterThanOrEqual(0);
        expect(seen[i]!.level, kind).toBeGreaterThanOrEqual(ZOMBIES[kind].level);
        if (kind === 'walker') continue;
        const before = seen[i]!.time - seen[i - 1]!.time;
        expect(before, `${kind} after the one before it`).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it('keeps five seconds clear on both sides of a newcomer that is still alive', () => {
    const sim = inLevel(2, 4);
    const [first, second, third] = [new Map<number, number>(), new Map<number, ZombieKind>(), new Set<ZombieKind>(['walker'])];
    pass(sim, 60, () => {
      for (const z of sim.zombies) if (!first.has(z.id)) first.set(z.id, sim.time), second.set(z.id, z.kind);
      // Whoever has been met may go, so that there is room.
      const old = sim.zombies.findIndex((z) => sim.time - first.get(z.id)! > 12);
      if (old >= 0) sim.zombies.splice(old, 1);
    });
    const ids = [...first.keys()].sort((a, b) => a - b);
    let newcomers = 0;
    ids.forEach((id, i) => {
      const kind = second.get(id)!;
      if (third.has(kind) || ids[i + 1] === undefined) return;
      third.add(kind);
      newcomers++;
      if (i > 0) expect(first.get(id)! - first.get(ids[i - 1]!)!).toBeGreaterThanOrEqual(FIRST_MEETING.before - 0.05);
      expect(first.get(ids[i + 1]!)! - first.get(id)!).toBeGreaterThanOrEqual(FIRST_MEETING.after - 0.05);
    });
    expect(newcomers).toBe(2);
  });

  it('sends the masters at the end of a level, several of them together as long as there is room', () => {
    for (const [level, seed] of [[3, 1], [4, 2], [5, 3], [6, 4], [7, 5]] as const) {
      const sim = inLevel(level, seed);
      const came: ZombieKind[] = [];
      let [together, last, hushes] = [0, 0, 0];
      const waited = new Map<number, number>();
      pass(sim, 220, () => {
        if (sim.level !== level) return;
        for (const z of sim.zombies) {
          if (z.id > last) {
            last = z.id;
            waited.set(z.id, sim.time);
            if (ZOMBIES[z.kind].master) came.push(z.kind);
            // Nobody else comes any more.
            else expect(came).toEqual([]);
          }
        }
        hushes += events(sim, 'hush').length;
        const here = (kind: ZombieKind) => sim.zombies.filter((z) => z.kind === kind).length;
        expect(here('conductor')).toBeLessThanOrEqual(MASTERS.together.conductor);
        expect(here('hive')).toBeLessThanOrEqual(MASTERS.together.hive);
        together = Math.max(together, here('conductor') + here('hive'));
        const old = sim.zombies.findIndex((z) => sim.time - waited.get(z.id)! > (ZOMBIES[z.kind].master ? 20 : 5));
        if (old >= 0) sim.zombies.splice(old, 1);
      });
      expect(came.slice(0, levelOf(level).masters.length), `level ${level}`).toEqual(levelOf(level).masters);
      expect(hushes).toBeGreaterThanOrEqual(1);
      expect(together).toBe(levelOf(level).masters.length);
    }
  });

  it('waits with a type that cannot be drawn yet', () => {
    const sim = new Simulation(seeded(5), { ready: (kind) => kind === 'walker' || kind === 'crawler' });
    sim.skipTo(5);
    sim.damageOff = true;
    pass(sim, 40, () => sim.zombies.length > 6 && sim.zombies.shift());
    expect(new Set(sim.zombies.map((z) => z.kind))).toEqual(new Set(['walker', 'crawler']));
  });

  it('pauses for a moment after a strike', () => {
    const sim = new Simulation(seeded(6));
    let count = 0;
    let struck = 0;
    pass(sim, 60, () => {
      if (sim.strikes === 1 && !struck) [struck, count] = [sim.time, Math.max(...sim.zombies.map((z) => z.id))];
      if (struck && sim.time < struck + STRIKES.spawnPause - 0.05) expect(Math.max(...sim.zombies.map((z) => z.id))).toBe(count);
    });
    expect(struck).toBeGreaterThan(0);
  });
});

describe('zombies with several words', () => {
  it('dies on its last word, with points for every word but only one kill', () => {
    const sim = withZombies({ kind: 'armoured', word: 'dark', coming: [null] });
    type(sim, 'dark');
    expect(sim.kills).toBe(0);
    expect(sim.target).toBeNull();
    const [wounded] = events(sim, 'wounded');
    expect(wounded).toMatchObject({ kind: 'armoured', left: 1 });
    expect(sim.score.points).toBe(4 * 10 + 40);
    const second = sim.zombies[0]!.words[0]!.text;
    finish(sim, 100);
    expect(sim.kills).toBe(1);
    expect(events(sim, 'killed')).toHaveLength(1);
    // The combo reaches x2 only after 20 letters.
    expect(sim.score.points).toBe(80 + second.length * 20 + 100);
  });

  it('The Conductor speaks a sentence, wants its spaces too, and darkens the station after each section', () => {
    const sim = withZombies({ word: 'zone', distance: 9 });
    sim.spawn('conductor', 'tunnel');
    const boss = sim.zombies.find((z) => z.kind === 'conductor')!;
    const sentence = [boss.words[0]!.text, ...boss.coming];
    expect(sentence).toHaveLength(4);
    // His words can only be read once he is near.
    expect(sim.isVisible(boss)).toBe(false);
    boss.distance = 10;
    sentence.forEach((section, i) => {
      expect(boss.words[0]!.text).toBe(section);
      type(sim, section!);
      const dark = events(sim, 'blackout').length;
      expect(dark).toBe(i < 3 ? 1 : 0);
      if (i === 3) return;
      expect(sim.targets().map((t) => t.word.text)).toEqual([sentence[i + 1]]);
      pass(sim, MASTERS.blackout + 0.05);
      expect(sim.targets().some((t) => t.word.text === 'zone')).toBe(true);
    });
    expect(sim.typing.wrong).toBe(0);
    expect(sim.kills).toBe(1);
    expect(sim.typing.correct).toBe(sentence.join('').length);
  });

  it('The Conductor cannot be killed without the spaces', () => {
    const sim = withZombies();
    sim.spawn('conductor', 'tunnel');
    const boss = sim.zombies[0]!;
    Object.assign(boss, { distance: 10, words: [{ text: 'do not leave', typed: 0, head: 0 }] });
    type(sim, 'donotleave');
    // Stuck in front of the first space, and every key after it was wrong.
    expect(boss.words[0]).toMatchObject({ text: 'do not leave', typed: 2 });
    expect(sim.typing.wrong).toBe(8);
    expect(events(sim, 'misfire')).toHaveLength(8);
    const shots = sim.guns.left;
    type(sim, ' not leave');
    // The space is fired like a letter.
    expect(sim.guns.left).toBe(shots - 10);
    expect(boss.words[0]!.text).not.toBe('do not leave');
    // One space too many is a mistake here, as in any sentence.
    boss.words[0] = { text: 'or lose them', typed: 0, head: 0 };
    type(sim, 'o ');
    expect(sim.typing.wrong).toBe(9);
  });

  it('a space after an ordinary word does no harm', () => {
    const sim = withZombies({ word: 'dark' }, { word: 'moss', x: 1 });
    type(sim, 'dark moss ');
    type(sim, ' ');
    expect(sim.typing).toMatchObject({ correct: 8, wrong: 0 });
    expect(events(sim, 'misfire')).toHaveLength(0);
    expect(sim.kills).toBe(2);
  });

  it('fingers that are still busy with his words when something takes them away do no harm', () => {
    const sim = withZombies();
    sim['vanished'].push({ text: 'do not leave', typed: 2, left: 1, following: false });
    type(sim, ' not leave');
    expect(sim.typing.wrong).toBe(0);
  });

  it('The Hive has a word on each of ten heads, typed in any order, and is thrown back a little each time', () => {
    const sim = withZombies();
    sim.damageOff = true;
    sim.kills = 90;
    sim.spawn('hive', 'tunnel');
    const hive = sim.zombies[0]!;
    hive.distance = 12;
    // It doesn't throw anything meanwhile, so there is no word of a shield among them.
    hive.attackIn = 9;
    expect(hive.words.map((w) => w.head)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(hive.words.map((w) => w.text[0])).size).toBe(10);
    for (let left = 9; left > 0; left--) {
      const at = hive.distance;
      // Any that you can read will do, so it need not be the nearest.
      const { word } = sim.targets().at(-1)!;
      type(sim, word.text);
      expect(events(sim, 'wounded')).toMatchObject([{ head: word.head, left }]);
      expect(hive.words.some((w) => w.head === word.head)).toBe(false);
      hive.attackIn = 9;
      pass(sim, HIVE.recoil.lasts);
      expect(hive.distance - at).toBeCloseTo(HIVE.recoil.by, 1);
    }
    pass(sim, 3, () => {});
    type(sim, sim.targets()[0]!.word.text);
    expect(sim.kills).toBe(91);
  });

  it('a Bloater takes one word from everyone near it when it dies, and can set off another', () => {
    const sim = withZombies(
      { kind: 'bloater', word: 'boom', x: 0, distance: 10 },
      { word: 'near', x: 1, distance: 11 },
      { kind: 'brute', word: 'huge', coming: [null, null], x: -1.5, distance: 12 },
      { kind: 'bloater', word: 'twin', x: 0, distance: 13 },
      { word: 'late', x: 0, distance: 15.5 },
      { word: 'away', x: 0, distance: 20 },
    );
    type(sim, 'boom');
    expect(sim.zombies.map((z) => z.id).sort()).toEqual([102, 105]);
    // One word for each Bloater.
    expect(wordsLeft(sim.zombies.find((z) => z.id === 102)!)).toBe(1);
    expect(sim.kills).toBe(4);
    expect(events(sim, 'killed').map((e) => e.by)).toEqual(['shot', 'burst', 'burst', 'burst']);
  });

  it('does not punish you for finishing a word that vanished under your fingers', () => {
    const sim = withZombies({ kind: 'bloater', word: 'boom' }, { word: 'grave', x: 1 }, { word: 'rot', distance: 25 });
    type(sim, 'boom');
    type(sim, 'grave');
    expect(sim.typing.wrong).toBe(0);
    expect(sim.score.streak).toBe(4);
    type(sim, 'rot');
    expect(sim.kills).toBe(3);
    pass(sim, 1);
    type(sim, 'g');
    expect(sim.typing.wrong).toBe(1);
  });
});

describe('power-ups', () => {
  /** A canister that is ready to be shot. */
  function withCanister(kind: 'freeze' | 'chain' | 'shockwave', ...list: About[]): Simulation {
    const sim = withZombies(...list);
    sim.powers.canister = { kind, word: { text: 'zap', typed: 0, head: 0 }, x: 1.3, distance: 6.6, time: 3, leaving: 0 };
    return sim;
  }

  it('appear now and then with a word of their own, wait, and leave', () => {
    const sim = new Simulation(seeded(11));
    sim.damageOff = true;
    sim.kills = 12;
    const shown: number[] = [];
    const kinds = new Set<string>();
    let there = 0;
    pass(sim, 400, () => {
      if (sim.zombies.length > 6) sim.zombies.shift();
      if (sim.canister && !there) there = sim.time;
      if (!sim.canister && there) shown.push(sim.time - there), (there = 0);
      if (sim.canister) kinds.add(sim.canister.kind);
    });
    expect(shown.length).toBeGreaterThan(4);
    expect(shown.length).toBeLessThan(14);
    for (const seconds of shown) expect(seconds).toBeCloseTo(14.6, 0);
    expect(kinds.size).toBe(3);
  });

  it('stay as long as you are typing them, and count as a word but not as a kill', () => {
    const sim = withCanister('freeze', {});
    sim.powers.canister!.time = 13;
    type(sim, 'za');
    pass(sim, 3);
    expect(sim.canister).not.toBeNull();
    type(sim, 'p');
    expect(sim.canister).toBeNull();
    expect(sim.kills).toBe(0);
    expect(sim.score.points).toBe(60);
  });

  it('Freeze slows every zombie by 60% for five seconds', () => {
    const walked = (frozen: boolean) => {
      const sim = withCanister('freeze', { distance: 25 });
      if (frozen) type(sim, 'zap');
      pass(sim, 1);
      const from = sim.zombies[0]!.distance;
      pass(sim, 3);
      const slow = from - sim.zombies[0]!.distance;
      pass(sim, 2);
      expect(sim.powers.pace).toBe(1);
      return slow;
    };
    expect(walked(true) / walked(false)).toBeCloseTo(POWERS.freeze.pace, 1);
  });

  it('Freeze also gives more time to dodge', () => {
    const sim = withCanister('freeze', { kind: 'spitter', distance: 12, attackIn: 0 });
    type(sim, 'zap');
    pass(sim, 3);
    expect(sim.attack).not.toBeNull();
    pass(sim, 2.5);
    expect(sim.attack).toBeNull();
    expect(sim.strikes).toBe(1);
  });

  it('Chain laser takes a word from the nearest zombie at the next three kills', () => {
    const sim = withCanister('chain', { word: 'one' }, { word: 'two', x: 0.5 }, { word: 'six', distance: 14 }, { word: 'ten', distance: 15 }, { word: 'big', distance: 18, kind: 'brute', coming: [null, null] }, { word: 'far', distance: 27 });
    type(sim, 'zap');
    type(sim, 'one');
    expect(events(sim, 'chained')).toMatchObject([{ from: 100, to: 101 }]);
    expect(sim.kills).toBe(2);
    type(sim, 'ten');
    expect(sim.kills).toBe(4);
    type(sim, 'far');
    expect(wordsLeft(sim.zombies[0]!)).toBe(2);
    expect(sim.powers.chains).toBe(0);
    finish(sim, 104);
    finish(sim, 104);
    expect(sim.kills).toBe(6);
  });

  it('Shockwave throws back regular zombies, but not masters', () => {
    const sim = withCanister('shockwave', { distance: 3 }, { word: 'cat', distance: 5, x: 1 }, { kind: 'conductor', word: 'mind', distance: 8, x: -3.3 });
    type(sim, 'zap');
    pass(sim, 2);
    const at = (kind: ZombieKind) => sim.zombies.filter((z) => z.kind === kind).map((z) => z.distance);
    expect(Math.min(...at('walker'))).toBeGreaterThan(11.9);
    expect(at('conductor')[0]).toBeCloseTo(8, 1);
    expect(sim.strikes).toBe(0);
  });
});

describe('how well you type', () => {
  it('measures speed only while there is something to shoot', () => {
    const sim = withZombies({ word: 'abcdefghijklmnopqrst', distance: 20 });
    pass(sim, 6);
    for (const letter of 'abcdefghijklmnopqrst') {
      type(sim, letter);
      pass(sim, 0.3);
    }
    pass(sim, 30);
    // 20 letters are 4 words. From the first to the last it took 5.7 seconds, and before that you were only looking.
    expect(sim.typing.speed).toBeCloseTo(42, 0);
    expect(sim.time).toBeGreaterThan(35);
  });

  it('names the three letters you miss most, and counts every wrong key', () => {
    const sim = withZombies({ word: 'grave' });
    type(sim, 'gxxrxaqqqvwe');
    expect(sim.typing.worst()).toEqual([{ letter: 'v', times: 3 }, { letter: 'r', times: 2 }, { letter: 'a', times: 1 }]);
    expect(sim.typing.accuracy).toBeCloseTo(5 / 12);
    type(sim, 'x');
    expect(sim.typing.wrong).toBe(8);
    expect(sim.score.bestStreak).toBe(1);
  });

  it('survives damaged saves of the personal best', () => {
    expect(readBests('{"easy":120,"normal":"x","hard":-4}')).toEqual({ easy: 120 });
    for (const text of [null, '', '{', '7', '[]', 'null']) expect(readBests(text)).toEqual({});
  });
});
