import { describe, expect, it } from 'vitest';
import { ATTACKS, BLOW, CONDUCTOR, DEATH, PLAYER, SHIELD, STRIKES, SWING_RANGE, ZOMBIES, nearest } from '../src/config/tuning';
import { Simulation, makeZombie, restsAt, type GameEvent, type Zombie } from '../src/core/simulation';
import { Dying, type Moment } from '../src/player/dying';
import { typingReport } from '../src/score/typingReport';
import { THREE_SYLLABLES } from '../src/typing/wordLists';
import { STEP, seeded } from './bot';

type Of<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>;
const all = <T extends GameEvent['type']>(events: readonly GameEvent[], what: T) => events.filter((e): e is Of<T> => e.type === what);
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));

function run(sim: Simulation, seconds: number, each?: () => void): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds && !sim.dead; t += STEP) {
    sim.update(STEP);
    events.push(...sim.takeEvents());
    each?.();
  }
  return events;
}

/** The Conductor alone, this far from the barricade, with a sentence that nobody types. */
function facing(distance: number, about: Partial<Zombie> = {}, seed = 4): { sim: Simulation; boss: Zombie } {
  const sim = new Simulation(seeded(seed));
  sim.spawningOff = true;
  const boss = makeZombie({ id: 1, kind: 'conductor', distance, attackIn: 99, words: [{ text: 'mind the gap', typed: 0, head: 0 }], coming: ['the last train', 'and the open mouth', 'of the tunnel'], ...about });
  sim.zombies = [boss];
  return { sim, boss };
}
/** He has just begun to whirl his lamp. */
function whirling(seed = 4, x = 0.5) {
  const now = facing(8, { attackIn: 0 }, seed);
  now.sim.player.x = x;
  now.sim.update(STEP);
  return now;
}

describe('the shield against the lamp', () => {
  it('shows a long word of three syllables, with a first letter of its own', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const { sim } = whirling(seed);
      const { word, up } = sim.shield!;
      expect(up).toBe(false);
      expect(THREE_SYLLABLES).toContain(word.text);
      expect(['m', 't', 'a', 'o']).not.toContain(word.text[0]);
      seen.add(word.text);
    }
    expect(seen.size).toBeGreaterThan(15);
  });

  it('stops the lamp on both halves of the walkway, and throws him back', () => {
    for (const x of [-2.6, -0.2, 0.2, 2.6]) {
      const { sim, boss } = whirling(4, x);
      const { low, high } = sim.attack!;
      type(sim, sim.shield!.word.text);
      expect(sim.shield!.up).toBe(true);
      const from = boss.distance;
      const events = [...sim.takeEvents(), ...run(sim, 4.2)];
      expect(all(events, 'shielded')[0]!.areas).toEqual([{ low, high }]);
      expect(all(events, 'landed')).toEqual([expect.objectContaining({ kind: 'swing', stopped: true })]);
      expect(sim.strikes).toBe(0);
      expect(boss.distance).toBeGreaterThan(from + CONDUCTOR.rebound.by * 0.7);
      run(sim, SHIELD.stands);
      expect(sim.shield).toBeNull();
    }
  });

  it('can still be left alone if you step aside, and hits you if you do neither', () => {
    const still = whirling();
    const events = run(still.sim, 4);
    expect(all(events, 'landed')[0]!.stopped).toBe(false);
    expect(still.sim.strikes).toBe(1);
    expect(typingReport(still.sim.typing).words.missed.some(({ why }) => why === 'shield')).toBe(true);
    const aside = whirling();
    aside.sim.moveDirection = -1;
    run(aside.sim, 4);
    expect(aside.sim.strikes).toBe(0);
  });

  it.each([0.12, 0.2, 0.3, 0.45])('leaves enough time for someone who needs %s seconds for a letter', (rhythm) => {
    for (let seed = 1; seed <= 12; seed++) {
      const { sim } = facing(8, { attackIn: 0.1 }, seed);
      const words = Array.from({ length: 6 }, () => ({ text: 'abcd' }));
      for (const word of words) [...word.text].forEach((_, i) => (sim.typing.pass(rhythm, true), sim.typing.hit(word, i)));
      while (!sim.shield) sim.update(STEP);
      const { text } = sim.shield.word;
      let time = 0;
      while (sim.attack) sim.update(STEP), (time += STEP);
      // Six tenths of a second to see it, and then every letter at your own speed.
      expect(time, text).toBeGreaterThan(0.6 + text.length * rhythm);
    }
  });
});

describe('his way to you', () => {
  it('takes about 40 seconds from 9 metres, and he never just stands there', () => {
    const { sim, boss } = facing(9, { attackIn: 1.5 });
    let still = 0;
    let longest = 0;
    let swings = 0;
    let last = boss.distance;
    while (!sim.dead && sim.time < 90) {
      sim.strikes = 0;
      sim.update(STEP);
      swings += all(sim.takeEvents(), 'warning').length;
      still = boss.doing.name === 'walking' && last - boss.distance < 0.1 * STEP ? still + STEP : 0;
      longest = Math.max(longest, still);
      last = boss.distance;
    }
    expect(sim.time).toBeGreaterThan(33);
    expect(sim.time).toBeLessThan(45);
    expect(longest).toBeLessThan(0.5);
    // He strikes from closer and closer.
    expect(swings).toBeGreaterThanOrEqual(3);
  });

  it('is slower on Easy and faster on Hard', () => {
    const takes = (difficulty: 'easy' | 'normal' | 'hard') => {
      const sim = new Simulation(seeded(4), { difficulty });
      sim.spawningOff = true;
      sim.zombies = [makeZombie({ id: 1, kind: 'conductor', distance: 9, attackIn: 99 })];
      while (!sim.dead && sim.time < 90) sim.update(STEP);
      return sim.time;
    };
    expect(takes('easy')).toBeGreaterThan(takes('normal') * 1.2);
    expect(takes('hard')).toBeLessThan(takes('normal') * 0.9);
  });

  it('goes back a little with every section of his sentence', () => {
    const { sim, boss } = facing(6);
    run(sim, 0.1);
    const before = boss.distance;
    type(sim, 'mind the gap');
    run(sim, CONDUCTOR.recoil.lasts);
    expect(boss.distance).toBeGreaterThan(before + 0.5);
    expect(boss.doing.name).toBe('walking');
    const later = boss.distance;
    run(sim, 2);
    expect(boss.distance).toBeLessThan(later);
  });

  it('leads straight to you, wherever you stand', () => {
    for (const x of [-3, 0, 3]) {
      for (const lane of [-4, 0, 4]) {
        const { sim, boss } = facing(8.5, { x: lane, lane });
        sim.player.x = x;
        run(sim, 60);
        expect(sim.death?.cause, `from ${lane} to ${x}`).toBe('blow');
        expect(Math.abs(boss.x - x), `from ${lane} to ${x}`).toBeLessThan(1);
      }
    }
  });

  it('is not blocked for ever by those who stand at the barricade', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { sim, boss } = facing(5, {}, seed);
      sim.zombies.push(...[-3.4, -2.4, -1.5, -0.6, 0.3, 1.2, 2.1, 3, 3.9].map((x, i) => makeZombie({ id: 10 + i, kind: 'walker', word: 'dark', x, lane: x, distance: 0.62 + (i % 3) * 0.75 })));
      for (let t = 0; t < 40 && !sim.dead; t += STEP) {
        sim.strikes = 0;
        sim.update(STEP);
      }
      expect(sim.death, `seed ${seed}, at ${boss.distance.toFixed(2)} m`).toMatchObject({ cause: 'blow', zombieId: 1 });
      expect(boss.distance).toBeLessThan(nearest('conductor') + BLOW.over);
    }
  });
});

describe('his last blow', () => {
  /** He has reached you. */
  const reached = (x = 0.5) => {
    const now = facing(nearest('conductor') + 0.3);
    now.sim.player.x = x;
    const events: GameEvent[] = [];
    while (!now.sim.dead && now.sim.time < 10) now.sim.update(STEP), events.push(...now.sim.takeEvents());
    return { ...now, events };
  };

  it('is the end, however healthy you are, and is no ordinary swing', () => {
    const { sim, events } = reached();
    expect(sim.death).toMatchObject({ cause: 'blow', zombieId: 1 });
    expect(all(events, 'smites')).toHaveLength(1);
    expect(all(events, 'death')).toHaveLength(1);
    expect(all(events, 'strike')).toHaveLength(0);
    expect(all(events, 'warning')).toHaveLength(0);
    expect(sim.fatalWord).toBe('mind the gap');
  });

  it('leaves no shield, no step aside and no last word', () => {
    const { sim, boss } = reached();
    expect([sim.shield, sim.attack, sim.targets().some(({ shield }) => shield)]).toEqual([null, null, false]);
    const { x } = sim.player;
    sim.moveDirection = -1;
    type(sim, 'mind the gapthe last trainand the open mouthof the tunnel');
    sim.shockwave();
    for (let t = 0; t < BLOW.lands + 0.1; t += STEP) sim.update(STEP);
    expect(sim.player.x).toBe(x);
    expect(sim.kills).toBe(0);
    expect(boss.doing.name).toBe('smiting');
    expect(sim.strikes).toBe(STRIKES.max);
  });

  it('takes a wall down that still stands', () => {
    const { sim, boss } = whirling();
    type(sim, sim.shield!.word.text);
    Object.assign(boss, { distance: nearest('conductor'), doing: { name: 'walking' } });
    sim.attack = null;
    sim.takeEvents();
    sim.update(STEP);
    expect(sim.death?.cause).toBe('blow');
    expect(sim.shield).toBeNull();
    // The picture takes the wall away with this one.
    expect(all(sim.takeEvents(), 'unshielded')).toHaveLength(1);
  });

  it('is his alone: nobody jumps on you, and he steps in front of you', () => {
    const { sim, boss } = facing(1.2);
    sim.zombies.push(makeZombie({ id: 2, kind: 'walker', word: 'dark', distance: 9, x: -3 }));
    sim.player.x = 2.4;
    while (!sim.dead) sim.update(STEP);
    const away = Math.abs(boss.x - 2.4);
    for (let t = 0; t < DEATH.lasts; t += STEP) sim.update(STEP);
    expect(sim.takeEvents().filter((e) => e.type === 'pounced' || e.type === 'maul')).toHaveLength(0);
    expect(Math.abs(boss.x - 2.4)).toBeLessThan(away);
    expect(boss.distance).toBeCloseTo(BLOW.stands, 2);
  });

  it('waits until the train has gone past', () => {
    const { sim } = facing(nearest('conductor'));
    sim['safeFor'] = 2;
    run(sim, 1.8);
    expect(sim.dead).toBe(false);
    run(sim, 0.4);
    expect(sim.death?.cause).toBe('blow');
  });
});

describe('fainting', () => {
  const start = { x: 0.5, y: PLAYER.walkwayHeight + PLAYER.eyeHeight, z: PLAYER.standBack, pitch: -0.04, yaw: 0.1, roll: 0.01 };

  it('comes with the blow: you look up at him, are struck down, reel, sink to your knees and fall', () => {
    const dying = new Dying('blow', { ...start }, 1, restsAt(start.x));
    const seen: [number, Moment][] = [];
    const heights: [number, number][] = [];
    let before = { ...dying.eyes };
    let shut = 0;
    let closed = false;
    for (let t = 0; t < DEATH.lasts; t += STEP) {
      for (const moment of dying.update(STEP)) seen.push([dying.time, moment]);
      const { eyes } = dying;
      expect(Math.hypot(eyes.x - before.x, eyes.y - before.y, eyes.z - before.z) / STEP).toBeLessThan(14);
      expect(eyes.z).toBeLessThan(3.75);
      heights.push([dying.time, eyes.y]);
      if (dying.struck < 0) expect([dying.dazed, dying.pace]).toEqual([0, 1]);
      if (dying.dark > 0.7 !== closed) (closed = !closed), closed && shut++;
      before = { ...eyes };
    }
    const at = (what: Moment) => seen.filter(([, moment]) => moment === what).map(([time]) => time);
    const high = (time: number) => heights.find(([t]) => t >= time)![1];
    expect(at('blow')).toHaveLength(1);
    expect(at('blow')[0]).toBeCloseTo(BLOW.lands, 1);
    expect(at('dropGun')[0]).toBeGreaterThan(BLOW.lands);
    expect(at('floor')[0]).toBeCloseTo(BLOW.floor, 1);
    // On your feet until then, on your knees after it, and then on your back.
    expect(high(BLOW.lands - 0.05)).toBeGreaterThan(1.9);
    expect(high(BLOW.lands + 1)).toBeLessThan(1.3);
    expect(dying.eyes.y).toBeLessThan(PLAYER.walkwayHeight + 0.35);
    // Black at the blow, then your eyes fall shut again and again, and stay shut.
    expect(shut).toBeGreaterThanOrEqual(3);
    expect(dying.dark).toBe(1);
    expect(seen.at(-1)![1]).toBe('heartbeat');
  });

  it('never lets the picture flash more than three times in a second', () => {
    const dying = new Dying('blow', { ...start }, 1, 0.5);
    const turns: number[] = [];
    let [before, rising] = [0, true];
    for (let t = 0; t < DEATH.lasts; t += STEP) {
      dying.update(STEP);
      const change = dying.dark - before;
      if (Math.abs(change) > 0.004 && change > 0 !== rising) (rising = !rising), turns.push(dying.time);
      before = dying.dark;
    }
    for (const time of turns) expect(turns.filter((t) => t >= time && t < time + 1).length).toBeLessThanOrEqual(6);
  });
});

it('is announced: he swings from less than nine metres, and no zombie of his size uses its hands', () => {
  expect(SWING_RANGE).toBeLessThan(ZOMBIES.conductor.hurry!.until);
  expect(ATTACKS.swing.warning).toBeGreaterThan(ATTACKS.spit.warning);
  const { sim } = facing(1.5);
  const events = run(sim, 20);
  expect(all(events, 'raised')).toHaveLength(0);
});
