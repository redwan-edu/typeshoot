import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARRIVED, DEATH, PLAYER, STRIKES, SWIPE, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { Simulation, makeZombie, restsAt, type Cause } from '../src/core/simulation';
import { Dying, type Moment } from '../src/player/dying';
import { Knock } from '../src/player/knock';
import { LightShow } from '../src/world/lightShow';
import { chooseHit, type HitPlace, type HitSpot } from '../src/zombies/hitSpots';

type About = Partial<Parameters<typeof makeZombie>[0]>;
const STEP = 1 / 60;
const KINDS = Object.keys(ZOMBIES) as ZombieKind[];
const CAUSES: Cause[] = ['claw', 'spit', 'lunge', 'swing'];

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function withZombies(...list: About[]): Simulation {
  const sim = new Simulation(seeded(1));
  sim.spawningOff = true;
  sim.zombies = list.map((z, i) => makeZombie({ id: 100 + i, kind: 'walker', word: 'dark', distance: 10, attackIn: 99, ...z }));
  return sim;
}
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));
const count = (sim: Simulation, what: string) => sim.takeEvents().filter((e) => e.type === what).length;

describe('one shot per letter', () => {
  it('fires for every correct letter, however many are typed within one frame', () => {
    const sim = withZombies({ word: 'nightmare' }, { word: 'dark', distance: 12 });
    type(sim, 'nightmaredark');
    const shots = sim.takeEvents().filter((e) => e.type === 'shot');
    expect(shots.map((s) => [s.zombieId, s.letter])).toEqual([...'nightmare'].map((_, i) => [100, i]).concat([...'dark'].map((_, i) => [101, i])));
    expect(shots.filter((s) => s.final)).toHaveLength(2);
    expect(sim.kills).toBe(2);
  });

  it('fires nothing for a wrong letter, and the next right one works at once', () => {
    const sim = withZombies({ word: 'dark' });
    type(sim, 'dxxa');
    const events = sim.takeEvents();
    expect(events.filter((e) => e.type === 'shot')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'misfire')).toHaveLength(2);
    expect(sim.target?.word.typed).toBe(2);
  });

  it('lets go when the target dies some other way, and only then', () => {
    const sim = withZombies({ word: 'dark' }, { word: 'bone' }, { word: 'eerie' });
    type(sim, 'da');
    sim.kill(101);
    expect(sim.target?.zombie?.id).toBe(100);
    sim.kill(100);
    expect(sim.target).toBeNull();
    sim.kill(100);
    type(sim, 'e');
    expect(sim.target?.zombie?.id).toBe(102);
  });
});

describe('strikes', () => {
  it('never takes two strikes for one mistake, even with everyone at the barricade at once', () => {
    const sim = withZombies(...[-3, -2, -1, 0, 1, 2, 3].map((x) => ({ x, distance: ARRIVED })));
    for (let t = 0; t < SWIPE.first + SWIPE.lands + STRIKES.invulnerable - 0.1; t += STEP) sim.update(STEP);
    expect(sim.strikes).toBe(1);
    expect(count(sim, 'strike')).toBe(1);
  });

  it.each(KINDS)('ends the run when a %s makes the fifth strike', (kind) => {
    const { stopAt, attack } = ZOMBIES[kind];
    const sim = withZombies({ kind, distance: attack === 'lunge' ? 5 : stopAt || ARRIVED, attackIn: attack ? 0 : 99 });
    sim.strikes = STRIKES.max - 1;
    for (let t = 0; t < 12 && !sim.dead; t += STEP) sim.update(STEP);
    expect(sim.dead).toBe(true);
    expect(count(sim, 'death')).toBe(1);
    if (kind === 'brute') expect(sim.death!.cause).toBe('lunge');
  });
});

describe('after death', () => {
  /** Dies with some of them around, then lets the whole sequence play. */
  function die(cause: Cause, x: number, around: number, each?: (sim: Simulation, time: number) => void) {
    const places = [-3.2, -1.7, 0, 1.6, 3.1].slice(0, around);
    const sim = withZombies(...places.map((at, i) => ({ x: at, distance: 3 + i * 1.7, kind: KINDS[(i * 3) % KINDS.length] })), { id: 7, x: x * 0.9, distance: ARRIVED });
    sim.player.x = x;
    sim.death = { cause, zombieId: 7, time: 0 };
    if (cause === 'claw') sim.zombies.find((z) => z.id === 7)!.doing = { name: 'striking', time: SWIPE.lands, hand: 'l', landed: true };
    for (let t = 0; t < DEATH.lasts; t += STEP) {
      sim.update(STEP * (t < DEATH.slowUntil ? DEATH.slowest : 1), STEP);
      each?.(sim, t);
    }
    return { sim, events: sim.takeEvents() };
  }

  it.each(CAUSES)('%s: they jump on you together and strike, whoever was there, and nobody stands in your head', (cause) => {
    for (const x of [-3.4, 0, 3.4]) {
      for (const around of [0, 2, 5]) {
        let closest = Infinity;
        let onYou = 0;
        const before = new Map<number, { x: number; distance: number }>();
        const { sim, events } = die(cause, x, around, (now, t) => {
          for (const z of now.zombies) {
            const last = before.get(z.id);
            if (last) expect(Math.hypot(z.x - last.x, z.distance - last.distance) / STEP, z.doing.name).toBeLessThan(9);
            before.set(z.id, { x: z.x, distance: z.distance });
          }
          if (t < DEATH.floor + 0.1) return;
          for (const z of now.zombies) closest = Math.min(closest, Math.hypot(z.x - restsAt(x), z.distance + DEATH.lies));
          if (t < DEATH.blows[2]!) onYou = now.zombies.filter((z) => z.doing.name === 'mauling' || z.doing.name === 'pouncing').length;
        });
        const about = `${cause} at ${x} with ${around}`;
        expect(closest, about).toBeGreaterThan(0.5);
        expect(closest, about).toBeLessThan(1.4);
        expect(onYou, about).toBeGreaterThanOrEqual(4);
        expect(sim.zombies.filter((z) => z.doing.name === 'mauling').length, about).toBe(DEATH.mob);
        const blows = events.filter((e) => e.type === 'maul');
        expect(blows, about).toHaveLength(DEATH.blows.length);
        expect(new Set(blows.map((e) => e.type === 'maul' && e.zombieId)).size, about).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('counts nothing any more', () => {
    const sim = withZombies({ distance: ARRIVED });
    sim.strikes = STRIKES.max - 1;
    while (!sim.dead && sim.time < 20) sim.update(STEP);
    const { time, score, strikes } = sim;
    sim.takeEvents();
    type(sim, 'dark');
    for (let t = 0; t < 5; t += STEP) sim.update(STEP);
    expect([sim.time, sim.score, sim.strikes, sim.kills]).toEqual([time, score, strikes, 0]);
    expect(new Set(sim.takeEvents().map((e) => e.type))).toEqual(new Set(['pounced', 'maul']));
  });
});

describe('the last moments', () => {
  const start = (x: number) => ({ x, y: PLAYER.walkwayHeight + PLAYER.eyeHeight, z: PLAYER.standBack, pitch: -0.04, yaw: 0.2, roll: 0.01 });
  const cases = CAUSES.flatMap((cause) => ([-1, 1] as const).map((side) => ({ cause, side })));

  it.each(cases)('$cause, falling to side $side: one smooth fall that ends lying on the floor', ({ cause, side }) => {
    const from = start(-side * 3);
    const dying = new Dying(cause, { ...from }, side, -side * 2.6);
    dying.update(0);
    for (const key of ['x', 'y', 'z', 'pitch', 'yaw', 'roll'] as const) expect(dying.eyes[key]).toBeCloseTo(from[key], 5);
    let before = { ...dying.eyes };
    const seen: Moment[] = [];
    let hidden = 0;
    let back = 0;
    const off: number[] = [];
    for (let t = 0; t < DEATH.lasts + 0.5; t += STEP) {
      const now = dying.update(STEP);
      seen.push(...now);
      if (now.some((m) => ['flicker', 'train', 'steady', 'torch', 'red'].includes(m))) off.push(t);
      const { eyes } = dying;
      const moved = Math.hypot(eyes.x - before.x, eyes.y - before.y, eyes.z - before.z);
      expect(moved / STEP).toBeLessThan(14);
      expect(eyes.y).toBeGreaterThan(0.12);
      // Over the barricade, never through it.
      if (Math.abs(eyes.z) < 0.25) expect(eyes.y).toBeGreaterThan(1.2);
      // Never through the wall behind you or beside you.
      expect(eyes.z).toBeLessThan(3.75);
      expect(Math.abs(eyes.x)).toBeLessThan(3.6);
      if (dying.dark > 0.99) hidden += STEP;
      if (t < 0.6) back = Math.max(back, eyes.z);
      before = { ...eyes };
    }
    // On your back, looking up at them, the head fallen to the side.
    expect(Math.abs(dying.eyes.roll)).toBeGreaterThan(0.3);
    expect(dying.eyes.pitch).toBeGreaterThan(0.1);
    expect(dying.eyes.y).toBeLessThan(PLAYER.walkwayHeight + 0.35);
    expect(dying.eyes.z).toBeCloseTo(DEATH.lies, 1);
    // Knocked back two feet first.
    expect(back).toBeGreaterThan(PLAYER.standBack + DEATH.back - 0.05);
    expect(hidden).toBeGreaterThan(0.3);
    // The lights go out one by one, long enough apart to be safe for people who can't take flashes.
    const lights = seen.filter((m) => ['flicker', 'train', 'steady', 'torch', 'red'].includes(m));
    for (let i = 1; i < off.length; i++) expect(off[i]! - off[i - 1]!).toBeGreaterThan(0.29);
    expect(lights).toEqual(['flicker', 'train', 'steady', 'torch', 'red']);
    expect(seen.filter((m) => m === 'floor')).toHaveLength(1);
    expect(seen.filter((m) => m === 'dropGun')).toHaveLength(1);
    expect(seen.at(-1)).toBe('heartbeat');
  });

  it('looks the closest one in the face, left or right', () => {
    for (const face of [{ x: 0.7, y: 1.4, z: 1.2 }, { x: -0.7, y: 1.4, z: 1.2 }]) {
      const dying = new Dying('claw', start(0), 1, 0);
      dying.face = face;
      for (let t = 0; t < 2; t += STEP) dying.update(STEP);
      expect(Math.sign(dying.eyes.yaw)).toBe(-Math.sign(face.x));
      expect(dying.eyes.pitch).toBeGreaterThan(0.2);
    }
  });

  it('jolts the head with every blow, and less for those who asked for it', () => {
    const jolt = (calm: number) => {
      const [still, hit] = [new Dying('claw', start(0), 1, 0, calm), new Dying('claw', start(0), 1, 0, calm)];
      let most = 0;
      for (let t = 0; t < 2.4; t += STEP) {
        still.update(STEP);
        hit.update(STEP);
        if (t > 1.8 && t <= 1.8 + STEP) hit.blow(1);
        most = Math.max(most, Math.abs(hit.eyes.yaw - still.eyes.yaw) + Math.abs(hit.eyes.roll - still.eyes.roll));
      }
      return most;
    };
    expect(jolt(1)).toBeGreaterThan(0.12);
    expect(jolt(1)).toBeLessThan(0.7);
    expect(jolt(0.3)).toBeLessThan(jolt(1) * 0.4);
  });

  it('can jump to the end without anything on the way', () => {
    const dying = new Dying('claw', start(0), 1, 0);
    dying.update(1.1);
    dying.finish();
    expect(dying.dark).toBe(1);
    expect(dying.update(1)).toEqual([]);
  });

  it('slows the world down while you are taken, and not after', () => {
    const dying = new Dying('claw', start(0), 1, 0);
    dying.update(0.2);
    expect(dying.pace).toBeCloseTo(DEATH.slowest);
    dying.update(1.2);
    expect(dying.pace).toBe(1);
  });
});

describe('the jolt', () => {
  it.each(CAUSES)('%s: throws your head around and lets it settle before the next strike', (cause) => {
    const far = [1, STRIKES.max - 1].map((strikes) => {
      const knock = new Knock();
      knock.hit(cause, 1, strikes);
      let most = 0;
      for (let t = 0; t < STRIKES.invulnerable; t += STEP) {
        knock.update(STEP);
        most = Math.max(most, Math.abs(knock.pitch) + Math.abs(knock.yaw) + Math.abs(knock.roll) + Math.abs(knock.push));
      }
      expect(Math.abs(knock.pitch) + Math.abs(knock.yaw) + Math.abs(knock.roll)).toBeLessThan(0.02);
      return most;
    });
    expect(far[0]).toBeGreaterThan(0.12);
    expect(far[1]).toBeGreaterThan(far[0]! * 1.2);
    expect(far[1]).toBeLessThan(1.3);
  });
});

describe('lights that die', () => {
  it('stay off until the next run', () => {
    const show = new LightShow();
    for (let t = 0; t < 2; t += STEP) show.update(STEP);
    for (const group of ['steady', 'flicker', 'train', 'red'] as const) show.turnOff(group);
    for (let t = 0; t < 1; t += STEP) show.update(STEP);
    for (const level of Object.values(show.levels)) expect(level).toBeLessThan(0.02);
    show.restore();
    for (let t = 0; t < 0.5; t += STEP) show.update(STEP);
    expect(show.levels.steady).toBeGreaterThan(0.5);
    expect(show.levels.red).toBeGreaterThan(0.2);
  });
});

describe('where a laser lands', () => {
  /** A round body: spots all around it, the upper ones being the head. */
  const spots: HitSpot[] = Array.from({ length: 200 }, (_, i) => {
    const angle = i * 2.4;
    const height = (i / 200) * 1.8;
    const normal = new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
    const place: HitPlace = height > 1.5 ? 'head' : height > 0.8 ? 'body' : 'leg';
    return { piece: 'skin', vertex: i, place, normal, rest: normal.clone().multiplyScalar(0.2).setY(height), bone: 0, head: 0 };
  });
  const whereIs = (spot: HitSpot, point: THREE.Vector3, normal: THREE.Vector3) => (point.copy(spot.rest), normal.copy(spot.normal));
  const gun = new THREE.Vector3(0.4, 1.8, 8);

  it('is always on the side that faces the gun', () => {
    const random = seeded(8);
    for (let i = 0; i < 200; i++) {
      const hit = chooseHit(spots, whereIs, gun, null, random)!;
      expect(hit.normal.dot(gun.clone().sub(hit.point))).toBeGreaterThan(0);
    }
  });

  it('is the head for the last letter', () => {
    const random = seeded(9);
    for (let i = 0; i < 100; i++) expect(chooseHit(spots, whereIs, gun, 'head', random)!.spot.place).toBe('head');
  });
});
