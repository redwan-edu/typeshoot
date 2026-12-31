import { describe, expect, it } from 'vitest';
import { ARRIVED, ATTACKS, BODIES, LUNGE_RANGE, PILLARS, PLAYER, SPAWN, STRIKES, SWIPE, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { roomAt } from '../src/core/crowd';
import { Simulation, makeZombie, type Zombie } from '../src/core/simulation';

type About = Partial<Parameters<typeof makeZombie>[0]>;
const STEP = 1 / 60;

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function run(sim: Simulation, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds && !sim.dead; t += STEP) {
    sim.update(STEP);
    each?.();
  }
}

function zombie(over: About): Zombie {
  return makeZombie({ id: 100, kind: 'walker', word: 'dark', distance: 10, attackIn: 99, ...over });
}

/** A simulation holding only the given zombies. */
function withZombies(...list: About[]): Simulation {
  const sim = new Simulation(seeded(1));
  sim.zombies = list.map((z, i) => zombie({ id: 100 + i, ...z }));
  return sim;
}

const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));

describe('typing', () => {
  it('locks on, burns letters and kills on the last one', () => {
    const sim = withZombies({ word: 'dark' });
    type(sim, 'dar');
    expect(sim.target?.word.typed).toBe(3);
    expect(sim.kills).toBe(0);
    type(sim, 'k');
    expect(sim.kills).toBe(1);
    expect(sim.zombies).toHaveLength(0);
    expect(sim.target).toBeNull();
    expect(sim.takeEvents().filter((e) => e.type === 'shot')).toHaveLength(4);
  });

  it('prefers the closest match', () => {
    const sim = withZombies({ word: 'dark', distance: 20 }, { word: 'dig', distance: 5 });
    type(sim, 'd');
    expect(sim.target?.word.text).toBe('dig');
  });

  it('counts a typo without losing the lock, progress or a strike', () => {
    const sim = withZombies({ word: 'dark' });
    type(sim, 'dax');
    expect(sim.typing.wrong).toBe(1);
    expect(sim.strikes).toBe(0);
    expect(sim.target?.word.typed).toBe(2);
  });

  it('ignores other zombies while locked', () => {
    const sim = withZombies({ word: 'dark' }, { word: 'run', distance: 4 });
    type(sim, 'dr');
    expect(sim.target?.word.text).toBe('dark');
    expect(sim.typing.wrong).toBe(1);
  });

  it('keeps progress when released and resumes at the next letter', () => {
    const sim = withZombies({ word: 'dark' });
    type(sim, 'da');
    sim.releaseTarget();
    type(sim, 'rk');
    expect(sim.kills).toBe(1);
  });

  it('cannot lock onto a zombie hidden by a pillar', () => {
    const pillar = PILLARS[1]!;
    const sim = withZombies({ word: 'dark', x: pillar.x, distance: pillar.distance + 1 });
    sim.player.x = pillar.x;
    type(sim, 'd');
    expect(sim.target).toBeNull();
  });
});

describe('movement', () => {
  it('stays on the walkway and reaches the edge', () => {
    const sim = withZombies();
    sim.moveDirection = 1;
    run(sim, 2);
    expect(sim.player.x).toBe(PLAYER.halfWidth);
    sim.moveDirection = 0;
    run(sim, 0.3);
    expect(sim.player.velocity).toBe(0);
  });

  it('can always reveal a hidden word by sliding, except right behind a pillar', () => {
    for (let d = ARRIVED; d <= SPAWN.distance; d += 0.25) {
      const [left, right] = roomAt(d, 0.36);
      for (let at = left; at <= right; at += 0.2) {
        if (PILLARS.some((p) => Math.abs(p.x - at) < p.halfSize + 0.36 && d > p.distance - p.halfSize - 0.36 && d < p.distance + p.halfSize + 2.5)) continue;
        const sim = withZombies({ x: at, distance: d });
        let seen = false;
        for (let x = -PLAYER.halfWidth; x <= PLAYER.halfWidth && !seen; x += 0.1) {
          sim.player.x = x;
          seen = sim.isVisible(sim.zombies[0]!);
        }
        expect(seen, `${at.toFixed(1)}, ${d} m`).toBe(true);
      }
    }
  });
});

describe('strikes', () => {
  const first = SWIPE.first + SWIPE.lands + 0.05;

  it('come from a hand that is raised first, and cost one health each', () => {
    const sim = withZombies({ distance: ARRIVED });
    sim.spawningOff = true;
    run(sim, first);
    expect(sim.strikes).toBe(1);
    const events = sim.takeEvents().filter((e) => ['raised', 'swipe', 'strike'].includes(e.type));
    expect(events.map((e) => e.type)).toEqual(['raised', 'swipe', 'strike']);
    expect(events.at(-1)).toMatchObject({ cause: 'claw', strikes: 1 });
  });

  it('leave the zombies where they are: they strike again and again until the fifth kills you', () => {
    const sim = withZombies({ distance: ARRIVED, x: -0.3 }, { word: 'run', distance: ARRIVED, x: 0.6 }, { word: 'cat', distance: 1.1 });
    sim.spawningOff = true;
    const times: number[] = [];
    run(sim, 30, () => {
      if (sim.strikes > times.length) times.push(sim.time);
      for (const z of sim.zombies) expect(z.distance).toBeLessThan(1.5);
      for (const z of sim.zombies) expect(z.doing.name).not.toBe('thrown');
    });
    expect(STRIKES.max).toBe(5);
    expect(sim.dead).toBe(true);
    expect(times).toHaveLength(5);
    for (let i = 1; i < 5; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(STRIKES.invulnerable - STEP);
    expect(times[4]).toBeLessThan(16);
  });

  it('take a single zombie some time, but it never gives up', () => {
    const sim = withZombies({ distance: ARRIVED });
    sim.spawningOff = true;
    run(sim, 30);
    expect(sim.dead).toBe(true);
    expect(sim.time).toBeGreaterThan(8);
    expect(sim.time).toBeLessThan(18);
  });

  it('do not come when you shoot it while its hand is up', () => {
    const sim = withZombies({ distance: ARRIVED, word: 'dark' });
    sim.spawningOff = true;
    run(sim, SWIPE.first + 0.2);
    expect(sim.zombies[0]!.doing.name).toBe('striking');
    type(sim, 'dark');
    run(sim, 3);
    expect(sim.strikes).toBe(0);
  });

  it('miss when you slide out of reach, and it shuffles after you', () => {
    const sim = withZombies({ distance: ARRIVED, x: 0 });
    sim.spawningOff = true;
    run(sim, SWIPE.first + 0.1);
    sim.moveDirection = 1;
    run(sim, 0.6);
    sim.moveDirection = 0;
    expect(sim.takeEvents().find((e) => e.type === 'swipe')).toMatchObject({ hits: false });
    expect(sim.strikes).toBe(0);
    run(sim, 6);
    expect(sim.zombies[0]!.x).toBeGreaterThan(0.7);
    expect(sim.strikes).toBeGreaterThan(0);
  });

  it('keep the letters you have typed', () => {
    const sim = withZombies({ word: 'dark', typed: 2, distance: ARRIVED });
    run(sim, first);
    expect(sim.strikes).toBe(1);
    expect(sim.zombies[0]!.words[0]!.typed).toBe(2);
  });

  it('cannot hurt while invulnerable', () => {
    const sim = withZombies({ distance: ARRIVED });
    sim.spawningOff = true;
    run(sim, first);
    sim.zombies[0]!.doing = { name: 'striking', time: SWIPE.lands - 0.1, hand: 'l', landed: false };
    run(sim, 0.5);
    expect(sim.strikes).toBe(1);
  });

  it('always kill in the end, once, and then nothing counts', () => {
    const sim = new Simulation(seeded(3));
    run(sim, 600);
    expect(sim.dead).toBe(true);
    expect(sim.strikes).toBe(STRIKES.max);
    const time = sim.time;
    sim.update(1);
    expect(sim.time).toBe(time);
    expect(sim.takeEvents().filter((e) => e.type === 'death')).toHaveLength(1);
  });

  it('never strikes with damage off', () => {
    const sim = new Simulation(seeded(4));
    sim.damageOff = true;
    run(sim, 120);
    expect(sim.strikes).toBe(0);
  });
});

describe('the dead', () => {
  it('stay on the floor, the oldest going first when there are too many', () => {
    const sim = withZombies(...Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, distance: 3 + i, x: (i % 3) - 1 })));
    for (let i = 0; i < 20; i++) sim.kill(100 + i);
    expect(sim.bodies).toHaveLength(BODIES.most);
    expect(sim.bodies.at(-1)!.id).toBe(119);
    expect(sim.bodies[0]!.id).toBe(120 - BODIES.most);
    for (const b of sim.bodies) expect(b.distance).toBeGreaterThanOrEqual(ARRIVED);
  });

  it('slow down whoever climbs over them, without stopping anyone', () => {
    const takes = (bodies: number) => {
      const sim = withZombies({ distance: 6, x: 0, lane: 0 });
      sim.spawningOff = sim.damageOff = true;
      for (let i = 0; i < bodies; i++) sim.bodies.push({ id: i, kind: 'walker', x: 0, distance: 5 - i * 0.9 });
      while (sim.zombies[0]!.distance > 1 && sim.time < 60) sim.update(STEP);
      return sim.time;
    };
    expect(takes(4)).toBeGreaterThan(takes(0) * 1.15);
    expect(takes(4)).toBeLessThan(takes(0) * 1.9);
  });
});

describe('dodging', () => {
  /** One attacker, in the place it attacks from. */
  const attackers: About[] = [
    { kind: 'spitter', distance: ZOMBIES.spitter.stopAt, attackIn: 0 },
    { kind: 'conductor', distance: 8, attackIn: 0 },
    { kind: 'conductor', distance: 2, attackIn: 0 },
    { kind: 'brute', distance: LUNGE_RANGE[1] - 0.1, attackIn: 0 },
    { kind: 'brute', distance: LUNGE_RANGE[0] + 0.5, attackIn: 0 },
  ];

  describe.each(attackers)('$kind from $distance m', (attacker) => {
    const { warning, travel } = ATTACKS[ZOMBIES[attacker.kind as ZombieKind].attack!];

    it('hits a player who stands still', () => {
      const sim = withZombies(attacker);
      sim.player.x = 0.5;
      run(sim, warning + travel + 0.1);
      expect(sim.strikes).toBe(1);
    });

    it('can be avoided from anywhere, even after reacting half a second late', () => {
      let tried = 0;
      for (let from = -4; from <= 4; from += 0.5) {
        for (let x = -PLAYER.halfWidth; x <= PLAYER.halfWidth; x += 0.25) {
          const sim = withZombies({ ...attacker, x: from, lane: from });
          sim.player.x = x;
          sim.update(STEP);
          if (!sim.attack) continue; // it cannot see the player from here, or a pillar is in the way
          tried++;
          run(sim, 0.5);
          sim.moveDirection = x > 0 ? -1 : x < 0 ? 1 : -1;
          run(sim, warning + travel - 0.5);
          expect(sim.strikes, `attacker at ${from}, player at ${x}`).toBe(0);
        }
      }
      expect(tried).toBeGreaterThan(100);
    });

    it('is cancelled by killing the attacker', () => {
      const sim = withZombies({ ...attacker, word: 'dark' });
      run(sim, 0.5);
      expect(sim.attack).not.toBeNull();
      type(sim, 'dark');
      run(sim, 2.5);
      expect(sim.strikes).toBe(0);
    });
  });

  it('never lets two attacks happen at once', () => {
    const sim = withZombies({ kind: 'spitter', distance: 12, x: -1, attackIn: 0 }, { kind: 'spitter', distance: 12, x: 1, attackIn: 0 }, { kind: 'conductor', distance: 8, attackIn: 0 });
    sim.damageOff = true;
    let busy = 0;
    run(sim, 30, () => {
      const attacking = sim.zombies.filter((z) => z.doing.name === 'attacking' && z.doing.time < ATTACKS[z.doing.kind].warning).length;
      expect(attacking).toBeLessThanOrEqual(1);
      busy = Math.max(busy, attacking);
    });
    expect(busy).toBe(1);
  });

  it('sends a Brute that misses staggering back', () => {
    const sim = withZombies({ kind: 'brute', distance: 7, attackIn: 0 });
    sim.update(STEP);
    sim.moveDirection = 1;
    run(sim, ATTACKS.lunge.warning + ATTACKS.lunge.travel);
    expect(sim.zombies[0]!.distance).toBeLessThan(1.2);
    run(sim, 1.2);
    expect(sim.zombies[0]!.distance).toBeGreaterThan(1.8);
    expect(sim.zombies[0]!.distance).toBeLessThan(3);
    expect(sim.strikes).toBe(0);
  });
});
