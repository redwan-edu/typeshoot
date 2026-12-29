import { describe, expect, it } from 'vitest';
import { KNEELS, SLOW, SPREE, type ZombieKind } from '../src/config/tuning';
import { Simulation, makeZombie } from '../src/core/simulation';
import { SlowMotion } from '../src/core/slowMotion';
import { seeded } from './puppets';

const STEP = 1 / 60;

function withZombies(...list: Partial<Parameters<typeof makeZombie>[0]>[]): Simulation {
  const sim = new Simulation(seeded(1));
  sim.spawningOff = true;
  sim.zombies = list.map((z, i) => makeZombie({ id: 100 + i, kind: 'walker', word: 'dark', distance: 10, attackIn: 99, ...z }));
  return sim;
}
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));
const seen = (sim: Simulation) => sim.takeEvents().map((e) => e.type);
/** Runs the game the way main.ts does: the world at its own pace, you at yours. */
function run(sim: Simulation, seconds: number): void {
  for (let t = 0; t < seconds - 1e-9; t += STEP) sim.update(STEP * sim.pace, STEP);
}

describe('slow motion', () => {
  it('starts at once, ends softly, and lasts as long as it says in your own time', () => {
    const slow = new SlowMotion();
    expect(slow.pace).toBe(1);
    slow.start(SLOW.close);
    expect(slow.pace).toBeCloseTo(SLOW.close.slowest);
    let before = slow.pace;
    let lasted = 0;
    while (slow.pace < 1) {
      slow.update(STEP);
      lasted += STEP;
      expect(slow.pace).toBeGreaterThanOrEqual(before - 1e-9);
      expect(slow.pace - before).toBeLessThan(0.12);
      before = slow.pace;
    }
    expect(lasted).toBeCloseTo(SLOW.close.lasts, 1);
  });

  it('is not cut off by a shorter one', () => {
    const slow = new SlowMotion();
    slow.start(SLOW.hive);
    slow.update(1);
    slow.start(SLOW.close);
    slow.update(1);
    expect(slow.pace).toBeCloseTo(SLOW.hive.slowest);
  });

  it('comes with a kill right in front of you, but not with every one in a crowd', () => {
    const sim = withZombies({ word: 'near', distance: 1.4 }, { word: 'next', distance: 1.4, x: 1 }, { word: 'far', distance: 9 });
    type(sim, 'far');
    expect(seen(sim)).not.toContain('closeCall');
    expect(sim.pace).toBe(1);
    type(sim, 'near');
    expect(seen(sim)).toContain('closeCall');
    expect(sim.pace).toBeLessThan(0.4);
    run(sim, 0.6);
    expect(sim.pace).toBe(1);
    type(sim, 'next');
    expect(seen(sim)).not.toContain('closeCall');
  });

  it('never drops or delays a letter', () => {
    const sim = withZombies({ word: 'near', distance: 1.4 }, { word: 'subway', distance: 9 });
    type(sim, 'near');
    for (const c of 'subway') {
      expect(sim.pace).toBeLessThan(1);
      sim.typeLetter(c);
      run(sim, STEP * 2);
    }
    expect(sim.kills).toBe(2);
    expect(sim.typing.wrong).toBe(0);
  });

  it('does not make you type faster than you do', () => {
    const [normal, slowed] = [false, true].map((slow) => {
      const sim = withZombies({ word: 'near', distance: slow ? 1.4 : 9 }, { word: 'subway', distance: 9 });
      type(sim, 'near');
      for (const c of 'subway') (sim.typeLetter(c), run(sim, 0.05));
      return sim.typing.time;
    });
    expect(slowed).toBeCloseTo(normal!, 5);
  });
});

describe('several kills in a row', () => {
  const list = Array.from({ length: SPREE.kills }, (_, i) => ({ word: ['one', 'two', 'six'][i]!, distance: 9 + i }));

  it('are celebrated when they come quickly', () => {
    const sim = withZombies(...list);
    for (const { word } of list) (type(sim, word), run(sim, 0.4));
    expect(seen(sim).filter((e) => e === 'spree')).toHaveLength(1);
  });

  it('and not when they take their time', () => {
    const sim = withZombies(...list);
    for (const { word } of list) (type(sim, word), run(sim, SPREE.within * 0.6));
    expect(seen(sim)).not.toContain('spree');
  });
});

describe('the end of a master', () => {
  it.each([['conductor', SLOW.master], ['hive', SLOW.hive]] as const)('of %s takes slow seconds in which nothing can hurt you', (kind, slow) => {
    const sim = withZombies({ kind, word: 'end', distance: 8 }, { kind: 'runner', word: 'claw', distance: 1.2 }, { word: 'hand', distance: 1.2, x: 0.8 });
    sim.zombies[0]!.words.length = 1;
    sim.zombies[0]!.coming = [];
    type(sim, 'end');
    expect(sim.zombies).toHaveLength(2);
    expect(sim.pace).toBeCloseTo(slow.slowest);
    run(sim, slow.lasts - 0.4);
    expect(sim.pace).toBeCloseTo(slow.slowest);
    run(sim, slow.safe - slow.lasts + 0.3);
    expect(sim.strikes).toBe(0);
    // And after that they do again. The Conductor's end only comes with the train.
    if (kind === 'conductor') while (sim.pace < 1) (run(sim, 0.05), expect(sim.strikes).toBe(0));
    run(sim, 8);
    expect(sim.strikes).toBeGreaterThan(0);
  });

  it('leaves no body of The Conductor on the platform', () => {
    const sim = withZombies({ kind: 'conductor', word: 'end', distance: 8 });
    sim.zombies[0]!.coming = [];
    type(sim, 'end');
    expect(sim.bodies).toHaveLength(0);
  });
});

describe('the Brute', () => {
  it('goes down on one knee before its last word, stands still, and gets up again', () => {
    const sim = withZombies({ kind: 'brute', word: 'arm', distance: 9 });
    const brute = sim.zombies[0]!;
    brute.coming = ['knee', 'end'];
    type(sim, 'arm');
    expect(brute.doing.name).not.toBe('kneeling');
    run(sim, 0.5);
    type(sim, 'knee');
    expect(brute.doing.name).toBe('kneeling');
    const { distance } = brute;
    run(sim, KNEELS - 0.1);
    expect(brute.doing.name).toBe('kneeling');
    expect(brute.distance).toBeCloseTo(distance, 1);
    run(sim, 1);
    expect(brute.doing.name).toBe('walking');
    expect(brute.distance).toBeLessThan(distance);
    type(sim, 'end');
    expect(sim.kills).toBe(1);
  });

  it('only strikes with the hand it still has', () => {
    const sim = withZombies({ kind: 'brute', word: 'arm', distance: 1.2 });
    sim.zombies[0]!.coming = ['knee', 'end'];
    type(sim, 'arm');
    const hands = new Set<string>();
    for (let t = 0; t < 12 && !sim.dead; t += STEP) {
      sim.update(STEP);
      for (const e of sim.takeEvents()) if (e.type === 'swipe') hands.add(e.hand);
    }
    expect([...hands]).toEqual(['r']);
  });
});

describe('the dead', () => {
  it.each(['walker', 'brute', 'hive'] as ZombieKind[])('stay where they fell, unless they turn to ash: %s', (kind) => {
    for (const stays of [true, false]) {
      const sim = withZombies({ kind, word: 'end', distance: 8 });
      sim.zombies[0]!.words.length = 1;
      sim.zombies[0]!.coming = [];
      sim.bodiesStay = stays;
      type(sim, 'end');
      expect(sim.bodies).toHaveLength(stays ? 1 : 0);
    }
  });
});
