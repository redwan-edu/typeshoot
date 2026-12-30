import { describe, expect, it } from 'vitest';
import { STEPS, Training } from '../src/core/training';
import { Simulation } from '../src/core/simulation';
import { firstTime } from '../src/ui/lessonCard';
import { seeded } from './bot';

const STEP = 1 / 60;
const start = () => new Training(seeded(7), { weapon: 'sniper' });
/** Lets time go by until something is true, and returns how long that took. */
function wait(sim: Training, until: () => boolean, most = 20): number {
  let t = 0;
  for (; t < most && !until(); t += STEP) {
    sim.update(STEP);
    sim.takeEvents();
  }
  expect(t, `${sim.step}: ${sim.lesson.text}`).toBeLessThan(most);
  return t;
}
function type(sim: Training, word: string): void {
  for (const letter of word) {
    sim.typeLetter(letter);
    sim.update(0.1);
    sim.takeEvents();
  }
}
/** To this step, as fast as possible. */
function upTo(step: (typeof STEPS)[number]): Training {
  const sim = start();
  if (step === 'shoot') return sim;
  type(sim, 'dead');
  wait(sim, () => sim.step === 'choose');
  if (step === 'choose') return sim;
  type(sim, 'coldbone');
  wait(sim, () => sim.step === 'dodge');
  if (step === 'dodge') return sim;
  wait(sim, () => sim.attack !== null);
  sim.moveDirection = 1;
  wait(sim, () => sim.step === 'shield');
  sim.moveDirection = 0;
  if (step === 'shield') return sim;
  wait(sim, () => sim.shield !== null);
  type(sim, sim.shield!.word.text);
  wait(sim, () => sim.zombies[0]!.words.length > 0);
  type(sim, sim.zombies[0]!.words[0]!.text);
  wait(sim, () => sim.step === 'weapon');
  if (step === 'weapon') return sim;
  sim.takeWeapon('blaster');
  wait(sim, () => sim.step === 'ready');
  return sim;
}

describe('the introduction', () => {
  it('goes through every step, once each has been done, and is over in a minute', () => {
    const sim = start();
    const seen = [sim.step];
    let time = 0;
    const go = (until: () => boolean) => {
      time += wait(sim, until);
      if (seen.at(-1) !== sim.step) seen.push(sim.step);
    };
    type(sim, 'dead');
    go(() => sim.step === 'choose');
    type(sim, 'bone');
    type(sim, 'cold');
    go(() => sim.step === 'dodge');
    go(() => sim.attack !== null);
    expect(sim.shield).toBeNull();
    sim.moveDirection = -1;
    go(() => sim.step === 'shield');
    go(() => sim.shield !== null);
    type(sim, sim.shield!.word.text);
    go(() => sim.zombies[0]!.words.length > 0);
    expect(sim.lesson.text).toBe('Now shoot it');
    type(sim, 'acid');
    go(() => sim.step === 'weapon');
    sim.takeWeapon('pistol');
    go(() => sim.step === 'ready');
    expect(sim.done).toBe(false);
    go(() => sim.done);
    expect(seen).toEqual(STEPS);
    expect(time).toBeLessThan(45);
  });

  it('waits for as long as you need, and nobody can hurt you', () => {
    for (const step of STEPS.slice(0, -1)) {
      const sim = upTo(step);
      for (let t = 0; t < 90; t += STEP) {
        sim.update(STEP);
        for (const event of sim.takeEvents()) expect(['strike', 'death', 'level']).not.toContain(event.type);
        for (const z of sim.zombies) expect(z.distance).toBeGreaterThan(4);
      }
      expect([sim.step, sim.strikes, sim.dead, sim.done]).toEqual([step, 0, false, false]);
    }
  });

  it('tells you what went wrong, until you get it right', () => {
    const sim = start();
    const { note } = sim.lesson;
    sim.typeLetter('x');
    expect(sim.lesson.note).toMatch(/begins with/);
    sim.typeLetter('d');
    expect(sim.lesson.note).toBe(note);
    sim.typeLetter('d');
    expect(sim.lesson.note).toMatch(/Wrong letter/);
    type(sim, 'ead');
    // Whoever types on after the word has done nothing wrong.
    sim.typeLetter('d');
    expect(sim.lesson.note).toBe(note);
  });

  it('spits again when you stay where you are, or are too slow with the shield', () => {
    const dodge = upTo('dodge');
    wait(dodge, () => dodge.attack !== null);
    wait(dodge, () => dodge.attack === null);
    expect(dodge.lesson.note).toMatch(/hit you/);
    expect(wait(dodge, () => dodge.attack !== null)).toBeLessThan(4);
    const shield = upTo('shield');
    wait(shield, () => shield.shield !== null);
    wait(shield, () => shield.attack === null);
    expect(shield.lesson.note).toMatch(/before the poison lands/);
    wait(shield, () => shield.shield !== null);
  });

  it('gives you time to read: the warning is much longer than in a run', () => {
    const sim = upTo('dodge');
    wait(sim, () => sim.attack !== null);
    expect(wait(sim, () => sim.attack === null)).toBeGreaterThan(3);
  });

  it('leaves nobody behind who could be mistaken for somebody in the run', () => {
    const sim = upTo('ready');
    expect(sim.zombies).toEqual([]);
    expect(sim.bodies).toHaveLength(4);
    expect(Math.max(...sim.bodies.map(({ id }) => id))).toBeLessThan(0);
    const run = new Simulation(seeded(1));
    run.bodies = sim.bodies;
    for (let t = 0; t < 30; t += STEP) run.update(STEP);
    expect(Math.min(...run.zombies.map(({ id }) => id))).toBeGreaterThan(0);
  });
});

it('something new is explained when it first appears, and only what the introduction leaves out', () => {
  expect(firstTime({ type: 'arrived', kind: 'conductor', zombieId: 1 })?.text).toMatch(/spaces/);
  expect(firstTime({ type: 'canister', kind: 'freeze' })?.note).toMatch(/slows/);
  expect(firstTime({ type: 'warning', kind: 'lunge', zombieId: 1, slower: 1 })?.keys).toEqual(['←', '→']);
  for (const event of [{ type: 'warning', kind: 'spit', zombieId: 1, slower: 1 }, { type: 'level', level: 2 }, { type: 'misfire' }] as const) expect(firstTime(event)).toBeNull();
});
