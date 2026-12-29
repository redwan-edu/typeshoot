import { describe, expect, it, vi } from 'vitest';
import { DIFFICULTIES, FIRST_MEETING, MASTERS, POWERS, STRIKES, TIERS, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { intervalAt, masterAt } from '../src/core/arrivals';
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
  sim.zombies = list.map((z, i) => makeZombie({ id: 100 + i, kind: 'walker', word: 'dark', distance: 10, attackIn: 99, ...z }));
  return sim;
}
/** Types text as you would: without the spaces. */
const type = (sim: Simulation, text: string) => [...text.replaceAll(' ', '')].forEach((c) => sim.typeLetter(c));
const pass = (sim: Simulation, seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds && !sim.dead; t += STEP) {
    sim.update(STEP);
    each?.();
  }
};
const events = <T extends GameEvent['type']>(sim: Simulation, what: T) => sim.takeEvents().filter((e): e is Of<T> => e.type === what);
const finish = (sim: Simulation, id: number) => type(sim, sim.zombies.find((z) => z.id === id)!.words[0]!.text);

describe('tiers', () => {
  it('follow from kills, and words keep coming faster', () => {
    const sim = new Simulation(seeded(1));
    const at = [0, 14, 15, 34, 35, 59, 60, 89, 90, 129, 130, 500].map((kills) => ((sim.kills = kills), sim.tier + 1));
    expect(at).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    let before = Infinity;
    for (let kills = 0; kills < 300; kills++) {
      sim.kills = kills;
      const now = intervalAt(kills, sim.tier);
      expect(now).toBeLessThanOrEqual(before);
      // No sudden jump: never more than a sixth quicker from one kill to the next.
      if (before < Infinity) expect(now / before).toBeGreaterThan(0.83);
      before = now;
    }
  });

  it('are 25% slower on Easy and 25% faster on Hard', () => {
    const [easy, normal, hard] = DIFFICULTIES.map((d) => 1 / intervalAt(20, 1, d));
    expect(easy! / normal!).toBeCloseTo(0.75);
    expect(hard! / normal!).toBeCloseTo(1.25);
  });

  it('brings a new word at the pace of the tier, and counts every word of a zombie', () => {
    const arrivals = (kills: number) => {
      const sim = new Simulation(seeded(3));
      sim.kills = kills;
      const list: { at: number; words: number }[] = [];
      let last = 0;
      pass(sim, 24, () => {
        for (const z of sim.zombies) if (z.id > last) list.push({ at: sim.time, words: wordsLeft(z) }), (last = z.id);
        sim.damageOff = true;
        if (sim.zombies.length > 8) sim.zombies.shift();
      });
      return list;
    };
    const walkers = arrivals(0);
    for (let i = 1; i < walkers.length; i++) expect(walkers[i]!.at - walkers[i - 1]!.at).toBeCloseTo(TIERS[0]!.interval, 1);
    const sim = new Simulation(seeded(3));
    sim.kills = 100;
    sim.spawn('brute', 'tunnel');
    expect(wordsLeft(sim.zombies[0]!)).toBe(3);
  });
});

describe('who arrives', () => {
  it('lets every type out of the tunnel alone the first time, and in its own tier', () => {
    for (const seed of [1, 2, 3]) {
      const { seen } = watch(seed, 125);
      const kinds = Object.keys(ZOMBIES).filter((k) => !ZOMBIES[k as ZombieKind].master) as ZombieKind[];
      for (const kind of kinds) {
        const i = seen.findIndex((s) => s.kind === kind);
        expect(i, kind).toBeGreaterThanOrEqual(0);
        const tier = TIERS.filter((t) => seen[i]!.kills >= t.fromKills).length - 1;
        expect(tier, kind).toBeGreaterThanOrEqual(ZOMBIES[kind].tier);
        if (kind === 'walker') continue;
        const before = seen[i]!.time - seen[i - 1]!.time;
        expect(before, `${kind} after the one before it`).toBeGreaterThanOrEqual(0.9);
      }
    }
    // Nobody follows a newcomer for a while, however fast words come.
    const sim = new Simulation(seeded(9));
    sim.kills = 15;
    sim.damageOff = true;
    pass(sim, 30);
    const [first, second] = sim.zombies.filter((z) => z.id <= 2).sort((a, b) => a.id - b.id);
    expect(first!.kind).toBe('runner');
    expect(second).toBeDefined();
  });

  it('keeps five seconds clear on both sides of a newcomer that is still alive', () => {
    const sim = new Simulation(seeded(4));
    sim.damageOff = true;
    const times = new Map<number, number>();
    const kinds = new Map<number, ZombieKind>();
    pass(sim, 60, () => {
      if (sim.time > 9 && sim.kills === 0) sim.kills = 15;
      for (const z of sim.zombies) if (!times.has(z.id)) times.set(z.id, sim.time), kinds.set(z.id, z.kind);
    });
    const id = [...kinds].find(([, kind]) => kind === 'runner')![0];
    expect(times.get(id)! - times.get(id - 1)!).toBeGreaterThanOrEqual(FIRST_MEETING.before - 0.05);
    expect(times.get(id + 1)! - times.get(id)!).toBeGreaterThanOrEqual(FIRST_MEETING.after - 0.05);
  });

  it('sends The Conductor at 35 kills, The Hive at 90, and then both in turn every 50 kills from 140', () => {
    expect([0, 1, 2, 3, 4].map(masterAt)).toEqual([
      { kills: 35, kind: 'conductor' }, { kills: 90, kind: 'hive' }, { kills: 140, kind: 'conductor' }, { kills: 190, kind: 'hive' }, { kills: 240, kind: 'conductor' },
    ]);
    let alone = 0;
    const { seen } = watch(5, 200, (sim) => {
      const master = sim.zombies.find((z) => ZOMBIES[z.kind].master);
      // Nobody joins a master.
      if (master && sim.zombies.some((z) => z.id > master.id)) alone++;
    });
    expect(alone).toBe(0);
    const masters = seen.filter((s) => ZOMBIES[s.kind].master);
    expect(masters.map((s) => s.kind)).toEqual(['conductor', 'hive', 'conductor', 'hive']);
    masters.forEach((s, i) => {
      expect(s.kills).toBeGreaterThanOrEqual(masterAt(i).kills);
      expect(s.kills).toBeLessThan(masterAt(i).kills + 9);
    });
  });

  it('waits with a type that cannot be drawn yet', () => {
    const sim = new Simulation(seeded(5), { ready: (kind) => kind === 'walker' || kind === 'crawler' });
    sim.damageOff = true;
    sim.kills = 100;
    pass(sim, 60, () => sim.zombies.length > 8 && sim.zombies.shift());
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

  it('The Conductor speaks a sentence, fills in the spaces, and darkens the station after each section', () => {
    const sim = new Simulation(seeded(2));
    sim.spawningOff = true;
    sim.zombies = [makeZombie({ id: 1, kind: 'walker', word: 'zone', distance: 9 })];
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
    expect(sim.typing.correct).toBe(sentence.join('').replaceAll(' ', '').length);
  });

  it('The Hive has a word on each of six heads, typed in any order, and is thrown back two metres each time', () => {
    const sim = new Simulation(seeded(3));
    sim.spawningOff = true;
    sim.kills = 90;
    sim.spawn('hive', 'tunnel');
    const hive = sim.zombies[0]!;
    hive.distance = 9;
    expect(hive.words.map((w) => w.head)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(hive.words.map((w) => w.text[0])).size).toBe(6);
    for (const head of [3, 0, 5, 1, 4]) {
      const at = hive.distance;
      type(sim, hive.words.find((w) => w.head === head)!.text);
      expect(events(sim, 'wounded')).toMatchObject([{ head, left: hive.words.length }]);
      pass(sim, 1);
      expect(hive.distance - at).toBeCloseTo(MASTERS.recoil, 1);
    }
    expect(hive.words.map((w) => w.head)).toEqual([2]);
    type(sim, hive.words[0]!.text);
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
    type(sim, 'abcdefghijklmnopqrst');
    pass(sim, 30);
    // 20 letters are 4 words, in 6 seconds.
    expect(sim.typing.speed).toBeCloseTo(40, 0);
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
