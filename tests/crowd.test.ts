import { describe, expect, it } from 'vitest';
import { ARRIVED, LANES, PILLARS, PLAYER, SPAWN, THROWN, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { apart, roomAt } from '../src/core/crowd';
import { Simulation, flying, makeZombie, type Zombie } from '../src/core/simulation';
import { canSee } from '../src/world/sight';
import { ROUTES, lastsFor, type Entrance } from '../src/zombies/entrances';

const STEP = 1 / 60;
const KINDS = Object.keys(ZOMBIES) as ZombieKind[];

function seeded(seed: number): () => number {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Overlaps deeper than this many metres would show. */
const TOUCH = 0.05;
const grounded = (z: Zombie) => !flying(z) && z.doing.name !== 'attacking' && z.doing.name !== 'entering';

function deepestOverlap(zombies: readonly Zombie[]): number {
  let deepest = 0;
  const list = zombies.filter(grounded);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const overlap = apart(list[i]!, list[j]!);
      if (overlap) deepest = Math.max(deepest, Math.hypot(overlap.x, overlap.distance));
    }
  }
  return deepest;
}

describe('walking', () => {
  it.each([['walker', 25], ['runner', 9], ['crawler', 19], ['armoured', 17], ['bloater', 30], ['screamer', 25], ['brute', 30]] as const)('%s reaches you in about %i seconds', (kind, seconds) => {
    for (const lane of LANES) {
      const sim = new Simulation(seeded(5));
      sim.spawningOff = true;
      sim.zombies = [makeZombie({ id: 1, kind, word: 'dark', x: lane, attackIn: 999 })];
      while (sim.zombies[0]!.distance > ARRIVED + 0.6 && sim.time < 60) sim.update(STEP);
      expect(sim.time, `lane ${lane}`).toBeGreaterThan(seconds * 0.88);
      expect(sim.time, `lane ${lane}`).toBeLessThan(seconds * 1.15);
    }
  });

  it('stops the Spitter at 12 metres, The Conductor at 8, and gives The Hive about 40 seconds from 20 metres until it rears up', () => {
    for (const [kind, stop] of [['spitter', 12], ['conductor', 8]] as const) {
      const sim = new Simulation(seeded(5));
      sim.spawningOff = sim.damageOff = true;
      sim.zombies = [makeZombie({ id: 1, kind, word: 'dark' })];
      for (let t = 0; t < 40; t += STEP) sim.update(STEP);
      expect(sim.zombies[0]!.distance).toBeCloseTo(stop, 1);
    }
    const sim = new Simulation(seeded(5));
    sim.spawningOff = sim.damageOff = true;
    sim.zombies = [makeZombie({ id: 1, kind: 'hive', word: 'dark' })];
    while (sim.zombies[0]!.distance > 20) sim.update(STEP);
    const seen = sim.time;
    while (sim.zombies[0]!.doing.name !== 'breaching' && sim.time - seen < 120) sim.update(STEP);
    expect(sim.time - seen).toBeGreaterThan(36);
    expect(sim.time - seen).toBeLessThan(43);
  });

  it.each(Array.from({ length: 12 }, (_, i) => i + 1))('never lets a mixed crowd overlap, jump, or walk through pillars and walls (seed %i)', (seed) => {
    const random = seeded(seed * 977);
    const sim = new Simulation(random);
    sim.damageOff = true;
    sim.spawningOff = true;
    const last = new Map<number, { x: number; distance: number }>();
    let wait = 0;
    let touching = 0;
    for (let t = 0; t < 90; t += STEP) {
      wait -= STEP;
      if (wait <= 0) {
        const crowd = sim.zombies.some((z) => ZOMBIES[z.kind].master) ? KINDS.filter((k) => !ZOMBIES[k].master) : KINDS;
        sim.spawn(crowd[Math.floor(random() * crowd.length)]!);
        wait = 1.6;
      }
      if (random() < 0.02) sim.moveDirection = Math.floor(random() * 3) - 1;
      sim.update(STEP);
      // Someone thrown onto another zombie gets a moment to roll off.
      touching = deepestOverlap(sim.zombies) > TOUCH ? touching + STEP : 0;
      if (touching >= 0.3) expect.fail(`two bodies in one place at ${t.toFixed(1)} s`);
      for (const z of sim.zombies) {
        const before = last.get(z.id);
        if (before && !flying(z) && z.doing.name !== 'attacking') {
          // Nobody moves faster than a run, except in the air and while sliding on after landing.
          const speed = Math.hypot(z.x - before.x, z.distance - before.distance) / STEP;
          if (speed >= (z.doing.name === 'thrown' ? 14.5 : 8)) expect.fail(`${z.kind} ${z.doing.name} moved at ${speed} m/s at ${t.toFixed(1)} s`);
        }
        last.set(z.id, { x: z.x, distance: z.distance });
        if (!grounded(z)) continue;
        const { radius } = ZOMBIES[z.kind];
        const [left, right] = roomAt(z.distance, radius);
        if (z.x < left - TOUCH || z.x > right + TOUCH) expect.fail(`${z.kind} in a wall at ${t.toFixed(1)} s`);
        for (const p of PILLARS) {
          const gap = Math.hypot(Math.max(0, Math.abs(z.x - p.x) - p.halfSize), Math.max(0, Math.abs(z.distance - p.distance) - p.halfSize));
          if (gap <= radius - TOUCH) expect.fail(`${z.kind} inside a pillar at ${t.toFixed(1)} s: ${gap}`);
        }
      }
      // Make room now and then, as a player would.
      if (sim.zombies.length > 8) sim.zombies.splice(Math.floor(random() * sim.zombies.length), 1);
    }
  });

  it('never leaves a zombie somewhere you cannot see it by sliding for longer than a moment', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const sim = new Simulation(seeded(seed * 571));
      sim.damageOff = true;
      const hidden = new Map<number, number>();
      for (let t = 0; t < 60; t += STEP) {
        sim.update(STEP);
        for (const z of sim.zombies) {
          let seen = z.doing.name === 'entering';
          for (let x = -3; x <= 3 && !seen; x += 0.25) seen = canSee(x, z.x, z.distance);
          hidden.set(z.id, seen ? 0 : (hidden.get(z.id) ?? 0) + STEP);
          expect(hidden.get(z.id), `seed ${seed}: ${z.kind} at ${z.x.toFixed(2)}, ${z.distance.toFixed(2)}`).toBeLessThan(1.5);
        }
        if (sim.zombies.length > 8) sim.zombies.shift();
      }
    }
  });

  it.each([[['conductor', 'hive']], [['conductor', 'conductor', 'hive']]] as const)('lets %s share the platform: The Hive rolls past, and nobody stands inside anyone', (masters) => {
    for (let seed = 1; seed <= 8; seed++) {
      const sim = new Simulation(seeded(seed * 97));
      sim.spawningOff = sim.damageOff = true;
      let touching = 0;
      let next = 0;
      for (let t = 0; t < 90 && !sim.zombies.some((z) => z.doing.name === 'breaching'); t += STEP) {
        if (next < masters.length && t >= next * 5 && sim.spawn(masters[next]!, 'tunnel')) next++;
        sim.update(STEP);
        touching = deepestOverlap(sim.zombies) > TOUCH ? touching + STEP : 0;
        if (touching >= 0.3) expect.fail(`seed ${seed}: two of them in one place at ${t.toFixed(1)} s`);
      }
      expect(next).toBe(masters.length);
      const hive = sim.zombies.find((z) => z.kind === 'hive')!;
      expect(hive.doing.name, `seed ${seed}, at ${hive.distance.toFixed(1)} m`).toBe('breaching');
    }
  });

  it('comes for you: zombies near the barricade follow when you slide', () => {
    const sim = new Simulation(seeded(1));
    sim.spawningOff = true;
    sim.zombies = [makeZombie({ id: 1, kind: 'walker', word: 'dark', x: 0, distance: 6 })];
    sim.moveDirection = 1;
    for (let t = 0; t < 3.5; t += STEP) sim.update(STEP);
    expect(sim.zombies[0]!.x).toBeGreaterThan(0.8);
  });
});

describe('nowhere is safe', () => {
  /** Lets a crowd come while you stand at one end, then dash to the other every 15 seconds. Returns the longest time nobody hit you. */
  const longestRest = (zombies: Zombie[], seed: number, first: 1 | -1, lasts: number): number => {
    const sim = new Simulation(seeded(seed));
    sim.spawningOff = sim.damageOff = true;
    sim.zombies = zombies;
    let [rest, longest] = [0, 0];
    for (let t = 0; t < lasts; t += STEP) {
      const side = Math.floor(t / 15) % 2 === 0 ? first : -first;
      if (Math.floor(t / 15) !== Math.floor((t - STEP) / 15)) rest = 0;
      sim.player.x += Math.max(-0.05, Math.min(0.05, side * PLAYER.halfWidth - sim.player.x));
      sim.update(STEP);
      rest = sim.takeEvents().some((e) => e.type === 'swipe' && e.hits) ? 0 : rest + STEP;
      longest = Math.max(longest, rest);
    }
    return longest;
  };

  it('two zombies never block each other for ever', () => {
    const zombies = ([['brute', -0.25, 0.5], ['crawler', 0.74, 0.96], ['bloater', -1.22, 1.87], ['walker', 0.25, 2.56], ['runner', 1.48, 2.64]] as const).map(([kind, x, distance], i) =>
      makeZombie({ id: i + 1, kind, word: 'dark', x, distance, attackIn: 999 }),
    );
    expect(longestRest(zombies, 3, 1, 15)).toBeLessThan(9);
  });

  it.each([1, 2, 3, 4])('a crowd always gets to you, wherever you stand (%i)', (part) => {
    const kinds = KINDS.filter((kind) => ZOMBIES[kind].stopAt === 0 && !ZOMBIES[kind].master);
    for (let seed = part * 100; seed < part * 100 + 8; seed++) {
      const random = seeded(seed * 77);
      const zombies = Array.from({ length: 2 + Math.floor(random() * 7) }, (_, i) =>
        makeZombie({ id: i + 1, kind: kinds[Math.floor(random() * kinds.length)]!, word: 'dark', x: -2.5 + random() * 5, distance: 1.5 + i * 0.9, attackIn: 999 }),
      );
      expect(longestRest(zombies, seed, seed % 2 ? 1 : -1, 45), `seed ${seed}`).toBeLessThan(13.5);
    }
  });
});

describe('entrances', () => {
  it.each(Object.keys(ROUTES) as Entrance[])('%s ends on the platform, clear of everything, without jumps', (way) => {
    const sim = new Simulation(seeded(2));
    sim.spawningOff = true;
    expect(sim.spawn('walker', way)).toBe(true);
    const z = sim.zombies[0]!;
    expect(sim.isVisible(z)).toBe(false);
    let before = { x: z.x, distance: z.distance };
    while (z.doing.name === 'entering') {
      sim.update(STEP);
      expect(Math.hypot(z.x - before.x, z.distance - before.distance)).toBeLessThan(0.12);
      before = { x: z.x, distance: z.distance };
    }
    expect(sim.time).toBeCloseTo(lastsFor(way), 1);
    const [left, right] = roomAt(z.distance, ZOMBIES.walker.radius);
    expect(z.x).toBeGreaterThanOrEqual(left - 0.01);
    expect(z.x).toBeLessThanOrEqual(right + 0.01);
    expect(z.height).toBe(0);
  });

  it('are used now and then, never for the first zombie', () => {
    let side = 0;
    let all = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const sim = new Simulation(seeded(seed * 331));
      sim.damageOff = true;
      const seen = new Set<number>();
      for (let t = 0; t < 30; t += STEP) {
        sim.update(STEP);
        for (const z of sim.zombies) {
          if (seen.has(z.id)) continue;
          seen.add(z.id);
          if (seen.size === 1) expect(z.doing.name).toBe('walking');
          all++;
          if (z.doing.name === 'entering') side++;
        }
      }
    }
    expect(side / all).toBeGreaterThan(0.08);
    expect(side / all).toBeLessThan(0.35);
  });
});

describe('the shockwave', () => {
  it('throws zombies back smoothly to at least 12 metres, onto free spots, and lets them get up', () => {
    const sim = new Simulation(seeded(3));
    sim.spawningOff = true;
    sim.zombies = [0, 1, 2, 3, 4].map((i) => makeZombie({ id: i + 1, kind: 'walker', word: 'dark', x: i - 2, distance: ARRIVED + i * 0.9 }));
    const start = new Map(sim.zombies.map((z) => [z.id, z.distance]));
    let before = new Map(start);
    sim.shockwave();
    sim.update(STEP);
    expect(sim.zombies.every((z) => z.doing.name === 'thrown')).toBe(true);
    before = new Map(sim.zombies.map((z) => [z.id, z.distance]));
    for (let t = 0; t < 1.6; t += STEP) {
      sim.update(STEP);
      for (const z of sim.zombies) {
        expect(Math.abs(z.distance - before.get(z.id)!)).toBeLessThan(0.45);
        before.set(z.id, z.distance);
      }
    }
    for (const z of sim.zombies) expect(z.distance).toBeGreaterThanOrEqual(THROWN.to - 0.01);
    expect(deepestOverlap(sim.zombies)).toBe(0);
    for (let t = 0; t < 3; t += STEP) sim.update(STEP);
    expect(sim.zombies.every((z) => z.doing.name === 'walking')).toBe(true);
  });

  it('moves neither The Hive nor The Conductor', () => {
    const sim = new Simulation(seeded(3));
    sim.spawningOff = true;
    sim.zombies = [makeZombie({ id: 1, kind: 'hive', word: 'dark', distance: 6 }), makeZombie({ id: 2, kind: 'conductor', word: 'cat', x: 3.3, distance: 8, attackIn: 99 })];
    sim.shockwave();
    for (let t = 0; t < 1.5; t += STEP) sim.update(STEP);
    expect(sim.zombies.find((z) => z.kind === 'hive')!.distance).toBeLessThan(6);
    expect(sim.zombies.find((z) => z.kind === 'conductor')!.distance).toBeCloseTo(8, 1);
  });
});

describe('the player', () => {
  it('starts moving in the very first step after a key press and reaches top speed in 0.15 seconds', () => {
    const sim = new Simulation(seeded(1));
    sim.spawningOff = true;
    sim.moveDirection = 1;
    sim.update(STEP);
    expect(sim.player.x).toBeGreaterThan(0);
    for (let t = STEP; t < PLAYER.accelTime; t += STEP) sim.update(STEP);
    expect(sim.player.velocity).toBeCloseTo(PLAYER.maxSpeed, 5);
    sim.moveDirection = 0;
    const from = sim.player.x;
    for (let t = 0; t < PLAYER.accelTime + STEP; t += STEP) sim.update(STEP);
    expect(sim.player.velocity).toBe(0);
    expect(sim.player.x - from).toBeLessThan(0.36);
  });

  it('slows down for the wall and then leans on it', () => {
    const sim = new Simulation(seeded(1));
    sim.spawningOff = true;
    sim.moveDirection = -1;
    let speed = 0;
    let hardest = 0;
    while (sim.time < 1.5) {
      sim.update(STEP);
      hardest = Math.max(hardest, Math.abs(sim.player.velocity - speed) / STEP);
      speed = sim.player.velocity;
    }
    expect(sim.player.x).toBe(-PLAYER.halfWidth);
    expect(sim.player.against).toBe(-1);
    // Running into a solid wall would take 240.
    expect(hardest).toBeLessThan((PLAYER.maxSpeed / PLAYER.accelTime) * 3.5);
    sim.moveDirection = 0;
    sim.update(STEP);
    expect(sim.player.against).toBe(0);
  });
});

it('keeps lanes inside the platform for every kind', () => {
  for (const kind of KINDS) {
    if (ZOMBIES[kind].master) continue;
    const [left, right] = roomAt(SPAWN.distance, ZOMBIES[kind].radius);
    for (const lane of LANES) expect(lane >= left - 0.2 && lane <= right + 0.2, `${kind} in lane ${lane}`).toBe(true);
  }
});
