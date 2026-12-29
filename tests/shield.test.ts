import { describe, expect, it } from 'vitest';
import { ATTACKS, POISON, SHIELD, STRIKES } from '../src/config/tuning';
import { joined } from '../src/core/shield';
import { Simulation, makeZombie, type GameEvent, type Zombie } from '../src/core/simulation';
import { Bot, STEP, seeded } from './bot';

type Of<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>;
const all = <T extends GameEvent['type']>(events: readonly GameEvent[], what: T) => events.filter((e): e is Of<T> => e.type === what);

function run(sim: Simulation, seconds: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds && !sim.dead; t += STEP) {
    sim.update(STEP);
    events.push(...sim.takeEvents());
  }
  return events;
}
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));

/** A Spitter that has just begun to spit at you, and a Walker far behind it. */
function spitting(seed = 3, word = 'dark'): { sim: Simulation; spitter: Zombie; walker: Zombie } {
  const sim = new Simulation(seeded(seed));
  sim.spawningOff = true;
  const spitter = makeZombie({ id: 1, kind: 'spitter', word: 'vomit', distance: 12, attackIn: 0 });
  const walker = makeZombie({ id: 2, kind: 'walker', word, distance: 15, x: 1.5 });
  sim.zombies = [spitter, walker];
  sim.update(STEP);
  return { sim, spitter, walker };
}
/** The Hive, about to throw. */
function throwing(distance: number, seed = 5): Simulation {
  const sim = new Simulation(seeded(seed));
  sim.spawningOff = true;
  sim.skipTo(5);
  sim.spawn('hive', 'tunnel');
  Object.assign(sim.zombies[0]!, { distance, attackIn: 0 });
  while (sim.globs.length === 0) sim.update(STEP);
  return sim;
}

describe('the shield', () => {
  it('shows a short word as soon as poison is coming, with a first letter of its own', () => {
    for (let seed = 1; seed < 60; seed++) {
      const { sim } = spitting(seed);
      const { word, up } = sim.shield!;
      expect(up).toBe(false);
      expect(word.text.length).toBeLessThanOrEqual(4);
      expect(['v', 'd']).not.toContain(word.text[0]);
      const letters = throwing(6, seed).targets().map((t) => t.word.text[0]);
      expect(new Set(letters).size).toBe(letters.length);
    }
  });

  it('leaves time to type it', () => {
    // Half a second to see it, then four letters at 35 words per minute.
    const needs = 0.5 + 4 * (12 / 35);
    expect(ATTACKS.spit.warning + ATTACKS.spit.travel).toBeGreaterThan(needs);
    expect(POISON.warning + POISON.travel).toBeGreaterThan(needs);
  });

  it('stops what the Spitter spits, and then goes away', () => {
    const { sim } = spitting();
    const { low, high } = sim.attack!;
    type(sim, sim.shield!.word.text);
    expect(sim.shield!.up).toBe(true);
    const events = [...sim.takeEvents(), ...run(sim, 2.4)];
    expect(all(events, 'shielded')[0]!.areas).toEqual([{ low, high }]);
    expect(all(events, 'shot')).toHaveLength(0);
    expect(all(events, 'landed')).toEqual([expect.objectContaining({ kind: 'spit', stopped: true })]);
    expect(all(events, 'unshielded')).toHaveLength(0);
    expect(sim.strikes).toBe(0);
    expect(all(run(sim, SHIELD.stands), 'unshielded')).toHaveLength(1);
    expect(sim.shield).toBeNull();
  });

  it('is no use when you are too late', () => {
    const { sim } = spitting();
    const { word } = sim.shield!;
    type(sim, word.text.slice(0, -1));
    const events = run(sim, 2.5);
    expect(all(events, 'landed')[0]!.stopped).toBe(false);
    expect(sim.strikes).toBe(1);
    expect(sim.shield).toBeNull();
    // The last letter was already on its way out of your fingers.
    sim.update(STEP);
    expect(sim.typing.wrong).toBe(0);
    expect(sim.locked).toBeNull();
  });

  it('stops every lump that The Hive throws together', () => {
    for (const distance of [4, 6, 10, 18]) {
      const sim = throwing(distance);
      const lumps = sim.globs.length;
      type(sim, sim.shield!.word.text);
      const events = run(sim, 2.55);
      expect(all(events, 'splashed').filter((e) => e.stopped)).toHaveLength(lumps);
      expect(sim.strikes).toBe(0);
    }
  });

  it('makes The Hive shrink back and think twice', () => {
    const gone = (shield: boolean) => {
      const sim = throwing(10);
      const hive = sim.zombies[0]!;
      if (shield) type(sim, sim.shield!.word.text);
      let wait = 0;
      sim.takeEvents();
      while (all(sim.takeEvents(), 'gathers').length === 0) sim.update(STEP), (wait += STEP);
      return { wait, distance: hive.distance };
    };
    const [without, behind] = [gone(false), gone(true)];
    expect(behind.wait - without.wait).toBeCloseTo(POISON.daunted, 0);
    expect(behind.distance).toBeGreaterThan(without.distance);
  });

  it('can be raised in the middle of another word, which you then finish', () => {
    const { sim, walker } = spitting(3, 'darkness');
    type(sim, 'dark');
    const { word } = sim.shield!;
    // Drawn again if it could be mistaken for the rest of the word you are typing.
    if ('ness'.includes(word.text[0]!)) return;
    type(sim, word.text);
    expect(sim.shield!.up).toBe(true);
    expect(sim.typing.wrong).toBe(0);
    expect(sim.locked).toBe(walker.words[0]);
    type(sim, 'ness');
    expect(sim.kills).toBe(1);
  });

  it('never begins with a letter that the word under your fingers still needs', () => {
    for (let seed = 1; seed < 60; seed++) {
      const sim = new Simulation(seeded(seed));
      sim.spawningOff = true;
      sim.zombies = [makeZombie({ id: 1, kind: 'spitter', word: 'vomit', distance: 12, attackIn: 0.2 }), makeZombie({ id: 2, kind: 'walker', word: 'blackberries', distance: 15, x: 1.5 })];
      type(sim, 'bl');
      run(sim, 0.4);
      expect('ackberries').not.toContain(sim.shield!.word.text[0]);
    }
  });

  it('lets a letter of your own word go first', () => {
    const { sim, walker } = spitting();
    const { word } = sim.shield!;
    walker.words = [{ text: `x${word.text}`, typed: 0, head: 0 }];
    type(sim, `x${word.text}`);
    expect(sim.kills).toBe(1);
    expect(word.typed).toBe(0);
  });

  it('goes back to nothing if your old word has gone meanwhile', () => {
    const { sim, walker } = spitting(3, 'darkness');
    type(sim, 'dar');
    const { text } = sim.shield!.word;
    if ('kness'.includes(text[0]!)) return;
    type(sim, text.slice(0, 1));
    sim.kill(walker.id, 'burst');
    type(sim, text.slice(1));
    expect(sim.shield!.up).toBe(true);
    expect(sim.locked).toBeNull();
  });

  it('disappears with the one who wanted to spit', () => {
    const { sim } = spitting();
    type(sim, 'vomit');
    run(sim, 0.1);
    expect(sim.shield).toBeNull();
  });

  it('does not stop a leap or the lamp', () => {
    for (const [kind, distance] of [['brute', 7], ['conductor', 8]] as const) {
      const sim = new Simulation(seeded(4));
      sim.spawningOff = true;
      sim.zombies = [makeZombie({ id: 1, kind, word: 'word', distance, attackIn: 0 })];
      sim.update(STEP);
      expect(sim.attack).not.toBeNull();
      expect(sim.shield).toBeNull();
      expect(all(run(sim, 2.2), 'landed')[0]!.stopped).toBe(false);
      expect(sim.strikes).toBe(1);
    }
  });

  it('keeps someone alive who would not get out of the way', () => {
    const survives = (shields: boolean) => {
      let hits = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const sim = throwing(16, seed);
        const bot = new Bot(sim, seeded(seed * 17), { wpm: 65, clumsy: 0.6, shields });
        for (let t = 0; t < 14 && !sim.dead; t += STEP) {
          bot.play();
          sim.update(STEP);
        }
        hits += sim.strikes;
      }
      return hits;
    };
    const [without, behind] = [survives(false), survives(true)];
    expect(behind).toBeLessThan(without * 0.6);
    expect(without).toBeLessThanOrEqual(6 * STRIKES.max);
  });

  it('is one wall where its marks touch', () => {
    expect(joined([{ low: -1.53, high: 0.03 }, { low: -3.03, high: -1.47 }])).toEqual([{ low: -3.03, high: 0.03 }]);
  });
});

describe('the time you get', () => {
  /** Someone who has typed for a while with this many seconds from letter to letter, and then meets a Spitter. */
  const facing = (rhythm: number) => {
    const sim = new Simulation(seeded(4));
    sim.spawningOff = true;
    const words = Array.from({ length: 6 }, () => ({ text: 'abcd' }));
    for (const word of words) [...word.text].forEach((_, i) => (sim.typing.pass(rhythm, true), sim.typing.hit(word, i)));
    sim.zombies = [makeZombie({ id: 1, kind: 'spitter', word: 'vomiting', distance: 12, attackIn: 0.1 })];
    const waits = () => {
      while (!sim.shield) sim.update(STEP);
      const { length } = sim.shield.word.text;
      let time = 0;
      let apart = 0;
      while (sim.attack) {
        sim.update(STEP);
        time += STEP;
        const { doing } = sim.zombies[0]!;
        // What you see it do and the mark on the floor stay together.
        if (sim.attack && doing.name === 'attacking') apart = Math.max(apart, Math.abs(ATTACKS.spit.warning + ATTACKS.spit.travel - sim.attack.timeLeft - doing.time));
      }
      return { time, length, apart };
    };
    return waits();
  };
  const usual = ATTACKS.spit.warning + ATTACKS.spit.travel;

  it('is the same for everyone who types fast enough', () => {
    for (const rhythm of [0.1, 0.2]) expect(facing(rhythm).time).toBeCloseTo(usual, 1);
  });

  it.each([0.35, 0.5, 0.65])('is enough for someone who needs %s seconds for a letter', (rhythm) => {
    const { time, length, apart } = facing(rhythm);
    expect(time).toBeGreaterThan(0.8 + length * rhythm * 1.2);
    expect(time).toBeLessThan(1.1 + length * rhythm * 1.35);
    expect(apart).toBeLessThan(0.06);
  });

  it('has an end, however slowly you type', () => {
    expect(facing(2).time).toBeLessThan(ATTACKS.spit.warning * SHIELD.most + ATTACKS.spit.travel + 0.1);
  });
});
