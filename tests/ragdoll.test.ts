import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { fallOf } from '../src/zombies/falls';
import type { Ball, PartName } from '../src/zombies/ragdoll';
import { puppetOf, seeded } from './puppets';

const STEP = 1 / 60;
const EYE = new THREE.Vector3(0, 2, 1.5);
const FALLING = (Object.keys(ZOMBIES) as ZombieKind[]).filter((k) => k !== 'hive');

/** Lets a zombie walk for a moment, shoots it, and waits until it lies still. */
function shoot(kind: ZombieKind, seed: number, about: { forward?: boolean; distance?: number; x?: number; others?: readonly Ball[]; seconds?: number } = {}) {
  const random = seeded(seed * 977 + 5);
  const { forward = random() < 0.5, others = [], seconds = 8 } = about;
  const puppet = puppetOf(kind, seed);
  const { speed } = ZOMBIES[kind];
  let distance = about.distance ?? 8;
  const walked = 0.6 + random();
  for (let t = 0; t < walked; t += STEP) puppet.update({ x: about.x ?? 0, distance: (distance -= about.distance ? 0 : speed * STEP), facing: 0, eye: EYE }, STEP);
  puppet.die(fallOf(kind, { forward, speed, side: random() * 2 - 1, blown: false }, random), random);
  const { ragdoll } = puppet;
  const start = ragdoll!.part('hips')!.clone();
  let down = 0;
  let lay = 0;
  let fastest = 0;
  const before = ragdoll!.part('skull')!.clone();
  for (let t = STEP; t < seconds; t += STEP) {
    puppet.lie(STEP, others, 0);
    const skull = ragdoll!.part('skull')!;
    if (t > 0.2) fastest = Math.max(fastest, skull.distanceTo(before) / STEP);
    before.copy(skull);
    if (!down && ragdoll!.part('chest')!.y < 0.4) down = t;
    if (!lay && ragdoll!.still) lay = t;
  }
  return { puppet, ragdoll: ragdoll!, start, down, lay, fastest, forward };
}

const PAIRS: readonly (readonly [PartName, PartName])[] = [['hip_l', 'knee_l'], ['knee_r', 'ankle_r'], ['shoulder_l', 'elbow_l'], ['elbow_r', 'wrist_r'], ['hips', 'belly'], ['belly', 'chest'], ['neck', 'skull'], ['shoulder_l', 'shoulder_r']];

describe('a zombie that is shot', () => {
  it.each(FALLING)('falls like a body: %s', (kind) => {
    const report: string[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      const { ragdoll, start, down, lay, fastest, forward, puppet } = shoot(kind, seed);
      const at = (name: PartName) => ragdoll.part(name)!;
      const { rig } = puppet.body;
      let stretch = 0;
      for (const [a, b] of PAIRS) {
        if (!ragdoll.part(a) || !ragdoll.part(b)) continue;
        const rest = { hip_l: 'thigh_l', knee_l: 'shin_l', knee_r: 'shin_r', ankle_r: 'foot_r', shoulder_l: 'arm_l', elbow_l: 'forearm_l', elbow_r: 'forearm_r', wrist_r: 'hand_r', hips: 'hips', belly: 'spine_3', chest: 'spine_5', neck: 'neck_1', skull: 'head', shoulder_r: 'arm_r' } as Record<string, string>;
        if (a === 'neck') continue;
        const long = rig.rest[rig.find(rest[a]!)]!.distanceTo(rig.rest[rig.find(rest[b]!)]!) * puppet.body.root.scale.y;
        stretch = Math.max(stretch, Math.abs(at(a).distanceTo(at(b)) / long - 1));
      }
      const highest = Math.max(...['hips', 'chest', 'skull'].map((n) => at(n as PartName).y));
      const lowest = Math.min(...['hips', 'chest', 'skull', 'wrist_l', 'wrist_r'].map((n) => at(n as PartName).y));
      const moved = Math.hypot(at('skull').x - start.x, at('skull').z - start.z);
      report.push(`${seed} ${forward ? 'forward' : 'back   '} down ${down.toFixed(2)} still ${lay.toFixed(2)} head dx ${(at('skull').x - start.x).toFixed(2)} dz ${(at('skull').z - start.z).toFixed(2)} highest ${highest.toFixed(2)} lowest ${lowest.toFixed(3)} stretch ${(stretch * 100).toFixed(0)}% head speed ${fastest.toFixed(1)}`);
      expect(moved).toBeLessThan(4);
      expect(lowest).toBeGreaterThan(0.01);
    }
    if (process.env.SHOW) console.log(`${kind}\n  ${report.join('\n  ')}`);
  });

  it.each([['spread out', 0.9], ['nearly on one spot', 0.12]])('piles up with others and stays down: %s', (_, wide) => {
    const random = seeded(31);
    const heap = Array.from({ length: 14 }, (_, i) => {
      const puppet = puppetOf((['walker', 'runner', 'armoured', 'brute'] as const)[i % 4]!, i);
      return { puppet, start: i * 0.35, x: (random() - 0.5) * wide, distance: 3 + (random() - 0.5) * wide, dead: false };
    });
    let highest = 0;
    let furthest = 0;
    for (let t = 0; t < 12; t += STEP) {
      for (const body of heap) {
        if (t < body.start) continue;
        if (!body.dead) {
          body.puppet.update({ x: body.x, distance: body.distance, facing: 0, eye: EYE }, STEP);
          body.puppet.die(fallOf('walker', { forward: random() < 0.5, speed: 0.8, side: random() * 2 - 1, blown: false }, random), random);
          body.dead = true;
        }
        body.puppet.lie(STEP, heap.filter((b) => b.dead && b !== body).flatMap((b) => b.puppet.ragdoll!.balls), 0);
        const hips = body.puppet.ragdoll!.part('hips')!;
        highest = Math.max(highest, hips.y);
        furthest = Math.max(furthest, Math.hypot(hips.x - body.x, hips.z + body.distance));
      }
    }
    const lie = heap.map((b) => b.puppet.ragdoll!.part('hips')!.y).sort((a, b) => a - b);
    const still = heap.filter((b) => b.puppet.ragdoll!.still).length;
    if (process.env.SHOW) console.log(`heap ${wide}: hips ${lie.map((y) => y.toFixed(2)).join(' ')} | highest ever ${highest.toFixed(2)} | moved ${furthest.toFixed(2)} | still ${still}`);
    // They lie on each other, but nobody is thrown up or away.
    expect(lie.at(-1)!).toBeGreaterThan(0.3);
    expect(lie.at(-1)!).toBeLessThan(1.1);
    // The Brute's own hips are at 1.2 while it stands.
    expect(highest).toBeLessThan(1.35);
    expect(furthest).toBeLessThan(2.5);
    expect(still).toBeGreaterThan(8);
    // A lot to work out, so it may take longer than usual.
  }, 30_000);
});
