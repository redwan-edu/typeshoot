import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXPRESS, PLATFORM, PLAYER, TRACK, ZOMBIES, groundAt, type ZombieKind } from '../src/config/tuning';
import { Express } from '../src/core/express';
import { Simulation, makeZombie, type GameEvent } from '../src/core/simulation';
import { crowd, type CarriageInfo } from '../src/world/expressView';
import { ROUTES } from '../src/zombies/entrances';
import { seeded } from './puppets';

const STEP = 1 / 60;
const read = <T>(file: string): T => JSON.parse(readFileSync(`public/assets/${file}`, 'utf8')) as T;

describe('the train on the free track', () => {
  /** Runs it on the world's time, and says when it set out each time. */
  function departures(express: Express, seconds: number, clear: (t: number) => boolean = () => true): number[] {
    const all: number[] = [];
    for (let t = STEP; t < seconds; t += STEP) {
      const before = express.time;
      express.update(STEP, clear(t));
      if (express.time !== null && before === null) all.push(t);
    }
    return all;
  }
  const someone = (id = 1, x = 0, distance = 8) => ({ id, x, distance });

  it('stays away until someone tall has died, and nothing shakes', () => {
    const express = new Express();
    expect(departures(express, 30)).toEqual([]);
    expect([express.quake, express.pace, express.due]).toEqual([0, 1, false]);
  });

  it('shakes the ground at once, and sets out as soon as his body can be at the track', () => {
    for (const x of [-4, -2, 0, 1.5, 3]) {
      const express = new Express();
      express.call(someone(1, x));
      express.update(0.2, true);
      expect(express.quake).toBeGreaterThan(0.6);
      expect(express.nose).toBeNull();
      const [sets] = departures(express, 5);
      expect(sets! + 0.2).toBeCloseTo(EXPRESS.waits[0] + EXPRESS.waits[1] * Math.max(0, x - EXPRESS.edge), 1);
    }
  });

  it('strikes him with its middle carriage, not with its front', () => {
    for (const distance of [2, 8, 16]) {
      const express = new Express();
      express.call(someone(4, 0, distance));
      while (express.arrives(4, distance)! > 0) express.update(STEP, true);
      const behind = express.nose! - distance;
      const middle = (EXPRESS.carriages * EXPRESS.long) / 2;
      expect(Math.abs(behind - middle)).toBeLessThan(EXPRESS.long);
      expect(express.arrives(99, distance)).toBeNull();
    }
  });

  it('shows all of it in slow motion, slowest when it strikes', () => {
    const express = new Express();
    express.call(someone());
    let own = 0;
    let slowest = { pace: 1, arrives: 9 };
    while (express.due) {
      const { pace } = express;
      if (express.arrives(1, 8)! > 0.1 && own > 0.3) expect(pace).toBeLessThan(0.7);
      if (pace < slowest.pace) slowest = { pace, arrives: express.arrives(1, 8)! };
      express.update(STEP * pace, true);
      own += STEP;
    }
    expect(slowest.pace).toBeCloseTo(EXPRESS.slow.strikes, 1);
    expect(Math.abs(slowest.arrives)).toBeLessThan(0.15);
    expect(own).toBeGreaterThan(6);
    expect(own).toBeLessThan(11);
    expect([express.pace, express.quake, express.nose, express.time]).toEqual([1, 0, null, null]);
  });

  it('knows how long something takes in your own time', () => {
    const express = new Express();
    express.call(someone());
    const said = express.takes(express.strikesIn!);
    let own = 0;
    while (express.arrives(1, 8)! > 0) {
      express.update(STEP * express.pace, true);
      own += STEP;
    }
    expect(own).toBeCloseTo(said, 1);
  });

  it('waits until nobody who is alive is on the track, and lets time go on as usual meanwhile', () => {
    const express = new Express();
    express.call(someone());
    const [first, ...more] = departures(express, 5, (t) => t > 4);
    expect(first).toBeGreaterThan(4);
    expect(first).toBeLessThan(4.1);
    expect(more).toEqual([]);
    const held = new Express();
    held.call(someone());
    departures(held, 4, () => false);
    expect(held.pace).toBe(1);
    expect(held.due).toBe(true);
  });

  it('comes once for two who die together, and takes a later one along if there is time', () => {
    const express = new Express();
    express.call(someone(1));
    express.call(someone(2, 1, 12));
    expect(departures(express, 20)).toHaveLength(1);
    expect(express.due).toBe(false);
    express.call(someone(3, -2));
    departures(express, 2);
    expect(express.time).not.toBeNull();
    // This one is struck by a carriage further back.
    express.call(someone(4, -3.5));
    expect(express.arrives(4, 8)!).toBeGreaterThan(express.arrives(3, 8)!);
    expect(express.arrives(4, 8)!).toBeLessThan((EXPRESS.carriages * EXPRESS.long) / EXPRESS.speed + 1);
    departures(express, 1.6);
    // And for this one it is too late, so he gets a train of his own.
    express.call(someone(5));
    expect(departures(express, 25)).toHaveLength(1);
  });
});

describe('a run with the train', () => {
  const kinds = Object.keys(ZOMBIES) as ZombieKind[];
  function after(kind: ZombieKind, seconds = 4): { sim: Simulation; events: GameEvent[] } {
    const sim = new Simulation(seeded(3));
    sim.spawningOff = true;
    sim.zombies = [makeZombie({ id: 7, kind, word: 'dark', distance: 8 })];
    sim.kill(7);
    const events: GameEvent[] = [];
    for (let t = 0; t < seconds; t += STEP) {
      sim.update(STEP);
      events.push(...sim.takeEvents());
    }
    return { sim, events };
  }

  it.each(kinds)('brings it for a %s only if that is a tall zombie', (kind) => {
    expect(after(kind).sim.express.due).toBe(kind === 'conductor');
  });

  it('sends nobody new over the tracks while it is due, and never moves you', () => {
    const sim = new Simulation(seeded(5));
    sim.skipTo(4);
    sim.damageOff = true;
    sim.zombies = [];
    let crossed = 0;
    let came = 0;
    let calm = 0;
    for (let t = 0; t < 90; t += STEP) {
      if (calm > 6) {
        sim.express.call({ id: -1, x: 0, distance: 8 });
        calm = 0;
      }
      const x = sim.player.x;
      const before = sim.express.time;
      sim.update(STEP);
      expect(sim.player.x).toBe(x);
      calm = sim.express.due ? 0 : calm + STEP;
      if (sim.express.time !== null && before === null) came++;
      sim.takeEvents();
      for (const z of sim.zombies) {
        const onTrack = z.x < PLATFORM.left && z.x > TRACK.free - EXPRESS.half - 0.4;
        if (onTrack) crossed++;
        if (onTrack && sim.express.nose !== null) expect(z.doing.name).not.toBe('entering');
        if (z.words.every((w) => w.typed === 0) && z.distance < 3) sim.kill(z.id);
      }
    }
    expect(came).toBeGreaterThan(3);
    expect(crossed).toBeGreaterThan(0);
  });
});

describe('the two tracks', () => {
  it('are where the model of the station has them', () => {
    const { tracks } = read<{ tracks: { free: number; wreck: number } }>('station/station.json');
    expect(tracks).toEqual({ free: TRACK.free, wreck: TRACK.wreck });
  });

  it('leave room for a train beside the platform, and between it and the old one', () => {
    expect(TRACK.free + EXPRESS.half).toBeLessThan(PLATFORM.left);
    expect(TRACK.free - EXPRESS.half).toBeGreaterThan(TRACK.wreck + EXPRESS.half);
  });

  it('are lower than the platform, with a ditch along it', () => {
    expect(groundAt(PLATFORM.left + 0.1)).toBe(0);
    expect(groundAt(TRACK.free)).toBe(TRACK.stones);
    expect(groundAt(PLATFORM.left - 0.05)).toBe(TRACK.ditch);
  });

  it('are crossed by everyone who leaves the old train', () => {
    const { marks } = ROUTES.train;
    expect(marks[0]!.x).toBeLessThan(TRACK.wreck + EXPRESS.half);
    expect(marks.at(-1)!.x).toBeGreaterThan(PLATFORM.left);
    // You stand where you always stood.
    expect(PLAYER.standBack).toBeGreaterThan(0);
  });
});

describe('the passengers', () => {
  const info = read<CarriageInfo>('express/express.json');
  const REACH = 0.392;
  const everyone = crowd(info, EXPRESS.carriages, 3, REACH, seeded(9));

  it('fill every window and door of a carriage as long as the rules say', () => {
    expect(info.length).toBeLessThan(EXPRESS.long);
    expect(info.half).toBe(EXPRESS.half);
    for (let carriage = 0; carriage < EXPRESS.carriages; carriage++) for (const [from, to] of [...info.windows, ...info.doors]) {
      const here = everyone.filter((p) => p.carriage === carriage && p.faces === 'side' && p.along > from && p.along < to);
      expect(here.filter(({ row }) => row === 0).length).toBeGreaterThanOrEqual(2);
      expect(here.length).toBeGreaterThanOrEqual(5);
    }
  });

  it('never come through the glass, however hard they push', () => {
    for (const p of everyone) {
      if (p.faces === 'side') expect(p.x + REACH * p.scale).toBeLessThan(info.half);
      else expect(p.along - REACH * p.scale).toBeGreaterThan(0);
      expect(Math.abs(p.x)).toBeLessThan(info.half - 0.1);
      expect(p.along).toBeGreaterThan(0);
      expect(p.along).toBeLessThan(info.length);
    }
  });
});
