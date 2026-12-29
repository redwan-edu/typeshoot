import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EXPRESS, PILLARS, PLATFORM, SLOW, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { Express } from '../src/core/express';
import { deathOf } from '../src/zombies/deaths';
import { fallOf } from '../src/zombies/falls';
import { LoosePiece } from '../src/zombies/loosePiece';
import { SIDE, type Fall, type Ragdoll } from '../src/zombies/ragdoll';
import type { TornPiece } from '../src/zombies/zombieModel';
import { LightShow, MIN_FLASH_GAP } from '../src/world/lightShow';
import { puppetOf, seeded } from './puppets';

const STEP = 1 / 60;
const EYE = new THREE.Vector3(0, 2, 1.5);
const KINDS = Object.keys(ZOMBIES) as ZombieKind[];
const about = (random: () => number, forward = random() < 0.5) => ({ forward, blown: false, side: random() * 2 - 1, speed: 2 });

describe('how each kind dies', () => {
  it.each(KINDS)('has its own steps, in order: %s', (kind) => {
    for (const gore of ['full', 'reduced'] as const) {
      const random = seeded(7);
      const { beats, stands } = deathOf(kind, about(random), random, gore);
      const times = beats.map(({ at }) => at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(stands).toBeLessThan(1);
      const names = beats.map(({ beat }) => beat);
      // Ash only for those who asked for it. The Conductor sinks into the water either way.
      expect(names.includes('ash')).toBe(gore === 'reduced' && kind !== 'conductor');
      if (gore === 'reduced') expect(names).not.toContain('erupts');
    }
  });

  it('makes The Hive swell and then burst, or cave in without blood for those who asked for it', () => {
    const beats = (gore: 'full' | 'reduced') => deathOf('hive', about(seeded(3)), seeded(3), gore);
    const { beats: bloody, stands } = beats('full');
    expect(bloody.map(({ beat }) => beat)).toEqual(['swells', 'erupts']);
    // It stays up until it bursts, and that takes long enough to see it coming.
    expect(bloody[1]!.at).toBe(stands);
    expect(stands / SLOW.hive.slowest).toBeGreaterThan(1.2);
    expect(beats('reduced').beats.map(({ beat }) => beat)).toEqual(['caves', 'wave', 'ash']);
  });

  /** Falls that push the body in another way are different falls. */
  const ways = (kind: ZombieKind, forward?: boolean) => {
    const random = seeded(11);
    const shape = ({ pushes }: Fall) => pushes.map(([, part]) => part.replace(/_[lr]$/, '')).join(' ');
    return new Set(Array.from({ length: 200 }, () => shape(fallOf(kind, about(random, forward), random)))).size;
  };
  it('knows several ways to fall for the two that come most often', () => {
    expect(ways('walker', true)).toBeGreaterThanOrEqual(3);
    expect(ways('walker', false)).toBeGreaterThanOrEqual(3);
    expect(ways('runner', true)).toBeGreaterThanOrEqual(3);
  });
});

/** Walks for a moment, is shot, and falls. Returns where a part ended up, next to where it was. */
function die(kind: ZombieKind, seed: number, { x = 0, distance = 8, seconds = 6, then }: { x?: number; distance?: number; seconds?: number; then?: (t: number, puppet: ReturnType<typeof puppetOf>) => void } = {}) {
  const random = seeded(seed * 31 + 1);
  const puppet = puppetOf(kind, seed);
  const { speed } = ZOMBIES[kind];
  let from = distance;
  for (let t = 0; t < 1.2; t += STEP) puppet.update({ x, distance: (from -= speed * STEP), facing: 0, eye: EYE }, STEP);
  puppet.die(fallOf(kind, { forward: true, speed: puppet.pace, side: random() * 2 - 1, blown: false }, random), random);
  const start = puppet.ragdoll!.middle.at.clone();
  for (let t = STEP; t < seconds; t += STEP) {
    then?.(t, puppet);
    puppet.lie(STEP, [], 0);
  }
  return { puppet, start, end: puppet.ragdoll!.middle.at.clone() };
}

describe('a body that keeps its speed', () => {
  const far = (kind: ZombieKind) => {
    const all = Array.from({ length: 8 }, (_, seed) => die(kind, seed + 1)).map(({ start, end }) => end.z - start.z);
    return all.reduce((sum, d) => sum + d, 0) / all.length;
  };
  it('slides on when a Crawler dies, and then stops', () => {
    expect(far('crawler')).toBeGreaterThan(0.45);
    expect(far('crawler')).toBeLessThan(3);
    expect(die('crawler', 3, { seconds: 8 }).puppet.ragdoll!.still).toBe(true);
  });
  it('carries a Runner further than a Walker', () => {
    expect(far('runner')).toBeGreaterThan(far('walker') + 0.4);
  });
});

describe('The Conductor', () => {
  const PLACES = [[0, 8], [1.5, 8], [-1.5, 8], [-1.7, 9], [-1.6, 17.6], [0, 16], [3, 3]] as const;
  /** The whole scene as the game plays it: his body, the train, and the slow motion. Calls you back after every step. */
  function scene(x: number, distance: number, seed: number, each: (ragdoll: Ragdoll, express: Express, own: number) => void, held = 0): void {
    const puppet = puppetOf('conductor', seed);
    const random = seeded(seed * 31 + 1);
    puppet.update({ x, distance, facing: 0, eye: EYE }, STEP);
    puppet.die(fallOf('conductor', { forward: false, speed: 0.3, side: 0.3, blown: false }, random), random);
    const express = new Express();
    express.call({ id: 1, x, distance });
    const ragdoll = puppet.ragdoll!;
    for (let own = 0; own < 9 + held; own += STEP) {
      const dt = STEP * express.pace;
      express.update(dt, own >= held);
      const eta = express.arrives(1, -ragdoll.middle.at.z);
      puppet.lie(dt, [], 0, eta === null ? null : { nose: express.nose === null ? null : -express.nose, eta });
      each(ragdoll, express, own);
    }
  }

  it.each(PLACES)('is shaken over to the track, past every column, and struck by the middle of the train, from x %d at %d m', (x, distance) => {
    for (const seed of [2, 5]) {
      let struck: { at: THREE.Vector3; behind: number; z: number } | null = null;
      let shocks = 0;
      let last: THREE.Vector3 | null = null;
      scene(x, distance, seed, (ragdoll, express, own) => {
        const { at } = ragdoll.middle;
        for (const p of PILLARS) expect(Math.abs(at.x - p.x) < p.halfSize && Math.abs(at.z + p.distance) < p.halfSize, `in a column after ${own.toFixed(2)} s`).toBe(false);
        shocks += ragdoll.stagger?.shocks.splice(0).length ?? 0;
        if (ragdoll.caught) {
          struck ??= { at: ragdoll.part('chest')!.clone(), behind: ragdoll.part('chest')!.z + express.nose!, z: at.z };
          return;
        }
        // Nothing pulls him through the air: his feet stay on the ground, and he never moves faster than somebody who stumbles.
        const feet = Math.min(ragdoll.part('ankle_l')!.y, ragdoll.part('ankle_r')!.y);
        if (own > 0.1) expect(feet, `off the ground after ${own.toFixed(2)} s`).toBeLessThan(0.75);
        if (last) expect(Math.hypot(at.x - last.x, at.z - last.z) / (STEP * express.pace)).toBeLessThan(9);
        last = at.clone();
      });
      expect(shocks).toBeGreaterThanOrEqual(4);
      expect(struck).not.toBeNull();
      const { at, behind, z } = struck!;
      expect(at.x).toBeLessThan(PLATFORM.left + 0.4);
      expect(Math.abs(z + distance)).toBeLessThan(2.2);
      expect(behind).toBeGreaterThan(EXPRESS.long * 1.5);
      expect(behind).toBeLessThan(EXPRESS.long * 3);
    }
  });

  it.each(PLACES)('is swept away along the side of the train until he is out of sight, from x %d at %d m', (x, distance) => {
    let end = 0;
    scene(x, distance, 5, (ragdoll) => {
      if (!ragdoll.caught) return;
      const chest = ragdoll.part('chest')!;
      end = chest.z;
      if (ragdoll.caught.time < 0.35 || chest.z < -40) return;
      // He hangs on its side, and is neither inside it nor back on the platform.
      expect(chest.x).toBeGreaterThan(SIDE - 0.15);
      expect(chest.x).toBeLessThan(PLATFORM.left + 0.3);
      expect(chest.y).toBeGreaterThan(0.3);
      expect(chest.y).toBeLessThan(2.95);
    });
    expect(end).toBeLessThan(-40);
  });

  it('keeps on shaking where he is while somebody holds the train up', () => {
    let struck = 0;
    scene(0, 8, 5, (ragdoll, express, own) => {
      if (own < 4) expect(express.nose).toBeNull();
      if (ragdoll.caught) struck ||= own;
      else expect(ragdoll.middle.at.x).toBeGreaterThan(SIDE);
    }, 4);
    expect(struck).toBeGreaterThan(4);
  });
});

/** A part of a real skeleton, without its skin. */
function torn(kind: ZombieKind, bone: string, radius: number): { piece: TornPiece; toWorld: THREE.Matrix4 } {
  const puppet = puppetOf(kind, 4);
  puppet.update({ x: 0, distance: 5, facing: 0, eye: EYE }, STEP);
  const { rig, root } = puppet.body;
  puppet.group.updateMatrixWorld(true);
  const piece: TornPiece = { root: new THREE.Group(), rig, middle: rig.rest[rig.find(bone)]!.clone(), radius, setDetail: () => {}, dispose: () => {} };
  return { piece, toWorld: root.matrixWorld.clone() };
}

describe('a part that comes off', () => {
  it('bounces and rolls when it is a helmet, and comes to rest', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { piece, toWorld } = torn('armoured', 'head', 0.18);
      const hits: number[] = [];
      const helmet = new LoosePiece(piece, 'helmet', toWorld, new THREE.Vector3(seed % 2 ? 1.1 : -1.1, 3.1, -1.2), 1, seeded(seed), (_, force, stiff) => (expect(stiff).toBe(true), hits.push(force)));
      for (let t = 0; t < 7; t += STEP) helmet.update(STEP, []);
      const { x, y, z } = helmet.middle;
      expect(hits.length).toBeGreaterThanOrEqual(2);
      expect(hits.at(-1)!).toBeLessThan(hits[0]!);
      expect(y).toBeGreaterThan(0.03);
      expect(y).toBeLessThan(0.25);
      const lies = helmet.middle.clone();
      for (let t = 0; t < 0.5; t += STEP) helmet.update(STEP, []);
      expect(helmet.middle.distanceTo(lies)).toBeLessThan(1e-6);
      expect(Math.hypot(x, z + 5)).toBeLessThan(5);
    }
  });

  it.each([['brute', 'arm_l', 'forearm_l'], ['hive', 'body_1', 'chest'], ['hive', 'body_4', 'chest_4']] as const)('flies off and flops down when it is flesh: %s %s', (kind, name, bone) => {
    const { piece, toWorld } = torn(kind, bone, 0.3);
    const start = piece.rig.at[piece.rig.find(bone)]!.clone().applyMatrix4(toWorld);
    let landed = 0;
    const loose = new LoosePiece(piece, name, toWorld, new THREE.Vector3(1.8, 2.5, 0), 1, seeded(2), (_, __, stiff) => (expect(stiff).toBe(false), landed++));
    let highest = 0;
    for (let t = 0; t < 6; t += STEP) {
      loose.update(STEP, []);
      highest = Math.max(highest, loose.middle.y);
    }
    expect(landed).toBe(1);
    expect(highest).toBeLessThan(4);
    expect(loose.middle.y).toBeLessThan(0.45);
    expect(loose.middle.y).toBeGreaterThan(0.02);
    expect(Math.abs(loose.middle.x - start.x)).toBeGreaterThan(0.4);
    for (const { at } of loose.balls) expect(at.distanceTo(loose.middle)).toBeLessThan(1.4);
  });
});

describe('the lights', () => {
  const play = (what: (show: LightShow) => void, seconds: number) => {
    const show = new LightShow(() => 0.5);
    for (let t = 0; t < 3; t += STEP) show.update(STEP);
    what(show);
    return Array.from({ length: Math.round(seconds / STEP) }, () => (show.update(STEP), show.levels.steady));
  };

  it('glow up once, softly, for several quick kills', () => {
    const levels = play((show) => show.pulse(), 1.5);
    expect(Math.max(...levels)).toBeGreaterThan(1.3);
    expect(levels.at(-1)!).toBeCloseTo(1, 1);
    const top = levels.indexOf(Math.max(...levels));
    levels.slice(1).forEach((level, i) => (i < top - 1 ? expect(level).toBeGreaterThanOrEqual(levels[i]! - 0.01) : i > top && expect(level).toBeLessThanOrEqual(levels[i]! + 0.01)));
  });

  it('never flash more than three times a second, however fast you kill', () => {
    const show = new LightShow(() => 0.5);
    const rises: number[] = [];
    let low = true;
    for (let t = 0; t < 20; t += STEP) {
      show.pulse();
      show.update(STEP);
      const { steady } = show.levels;
      if (steady < 1.1) low = true;
      else if (low && steady > 1.3) (rises.push(t), (low = false));
    }
    expect(rises.length).toBeGreaterThan(3);
    rises.slice(1).forEach((t, i) => expect(t - rises[i]!).toBeGreaterThan(MIN_FLASH_GAP));
  });

  it('burn up and go out when The Conductor dies, and then work again', () => {
    const levels = play((show) => show.surge(), 6);
    const top = levels.indexOf(Math.max(...levels));
    expect(levels[top]!).toBeGreaterThan(2.5);
    const after = levels.slice(top);
    expect(Math.min(...after)).toBeLessThan(0.1);
    expect(after.at(-1)!).toBeCloseTo(1, 1);
  });
});
