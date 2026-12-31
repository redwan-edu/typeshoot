import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ATTACKS, BLOW, BREACH, HIVE, ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { REEL_TIME, type Doing } from '../src/core/simulation';
import { ROUTES, follow, lastsFor, type Entrance } from '../src/zombies/entrances';
import type { Puppet, PuppetInput } from '../src/zombies/puppet';
import { puppetOf } from './puppets';

const STEP = 1 / 60;
const KINDS = Object.keys(ZOMBIES) as ZombieKind[];
const ON_TWO_LEGS = KINDS.filter((k) => k !== 'crawler' && k !== 'hive');
const EYE = new THREE.Vector3(0, 2, 1.5);

/** Points under a foot or hand that touch the floor, in the station's coordinates. */
function contacts(puppet: Puppet, kind: ZombieKind): THREE.Vector3[] {
  const { rig, root } = puppet.body;
  const matrix = new THREE.Matrix4().multiplyMatrices(puppet.group.matrix, root.matrix);
  const point = (bone: string, rest: THREE.Vector3) => rig.point(rig.find(bone), rest, new THREE.Vector3()).applyMatrix4(matrix);
  if (kind === 'crawler' || kind === 'hive') {
    // Hands: height is counted from where the wrist is when the palm lies flat.
    return ['l', 'r'].flatMap((s) => ['', '_2', '_3', '_4', '_5', '_6'].map((end) => `hand_${s}${end}`)).filter((n) => rig.has(n)).flatMap((n) => {
      const flat = kind === 'hive' ? rig.rest[rig.find(n)]!.y : 0.035;
      if (flat > 0.25) return []; // an arm that reaches for you
      const p = rig.at[rig.find(n)]!.clone().applyMatrix4(matrix);
      p.y -= flat * root.scale.y;
      return [p];
    });
  }
  return ['l', 'r'].flatMap((s) => {
    const foot = rig.rest[rig.find(`foot_${s}`)]!;
    const toes = rig.rest[rig.find(`toes_${s}`)]!;
    return [point(`foot_${s}`, new THREE.Vector3(foot.x, 0, foot.z - 0.03)), point(`foot_${s}`, new THREE.Vector3(toes.x, 0, toes.z))];
  });
}
/** Lets a zombie walk and measures how far feet or hands slip while they carry weight. */
function walk(kind: ZombieKind, seed: number, seconds: number, speed = ZOMBIES[kind].speed, bend = 0) {
  const puppet = puppetOf(kind, seed);
  let landings = 0;
  puppet.motion.onStep = () => landings++;
  let x = 0;
  let distance = 40;
  let before: THREE.Vector3[] = [];
  let slipped = 0;
  let touching = 0;
  let lowest = Infinity;
  let highestLow = 0;
  let worst = 0;
  const steps: number[] = [];
  for (let t = 0; t < seconds; t += STEP) {
    const facing = bend * Math.sin(t * 0.8);
    x += Math.sin(facing) * speed * STEP;
    distance -= Math.cos(facing) * speed * STEP;
    const had = landings;
    puppet.update({ x, distance, facing, eye: EYE }, STEP);
    if (landings > had) steps.push(t);
    const now = contacts(puppet, kind);
    if (t > 1.5) {
      const near = Math.min(...now.map((p) => p.y));
      lowest = Math.min(lowest, near);
      highestLow = Math.max(highestLow, near);
      now.forEach((p, i) => {
        // On the floor in this frame and the one before.
        if (p.y > 0.006 || before[i]!.y > 0.006) return;
        const slip = Math.hypot(p.x - before[i]!.x, p.z - before[i]!.z);
        slipped += slip;
        touching += STEP;
        worst = Math.max(worst, slip / STEP);
      });
    }
    before = now;
  }
  return { slip: slipped / touching, worst, touching: touching / (seconds - 1.5), lowest, highestLow, steps };
}

describe('feet and hands', () => {
  it.each(KINDS)('of the %s stay where they are put down', (kind) => {
    const all = [1, 2, 3, 4, 5, 6].map((seed) => walk(kind, seed, 8));
    const slip = Math.max(...all.map((r) => r.slip));
    if (process.env.SHOW) console.log(kind, all.map((r) => `${(r.slip * 100).toFixed(1)} (worst ${(r.worst * 100).toFixed(0)}) cm/s, touching ${r.touching.toFixed(2)}, low ${(r.lowest * 100).toFixed(1)}..${(r.highestLow * 100).toFixed(1)} cm, ${r.steps.length} steps`).join('\n   '));
    // Less than a tenth of the walking speed on average. Without the grip it would be the full speed.
    expect(slip).toBeLessThan(ZOMBIES[kind].speed * 0.1);
    for (const r of all) {
      expect(r.steps.length).toBeGreaterThan(5);
      expect(r.lowest).toBeGreaterThan(-0.02);
    }
  });

  it.each(ON_TWO_LEGS)('of the %s keep their grip in a bend', (kind) => {
    const { slip } = walk(kind, 9, 8, ZOMBIES[kind].speed, 0.5);
    expect(slip).toBeLessThan(ZOMBIES[kind].speed * 0.14);
  });
});

it('hands the pose over to the bones that are drawn, exactly', () => {
  for (const kind of KINDS) {
    const puppet = puppetOf(kind, 4);
    for (let t = 0; t < 1; t += STEP) puppet.update({ x: 0, distance: 10 - t, facing: 0.2, eye: EYE }, STEP);
    const { rig, root, heads } = puppet.body;
    root.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4().multiplyMatrices(puppet.group.matrix, root.matrix);
    root.traverse((o) => {
      if (!(o instanceof THREE.Bone) || /^(jaw|eye|word|lens)/.test(o.name)) return;
      const wanted = rig.at[rig.find(o.name)]!.clone().applyMatrix4(matrix);
      expect(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).distanceTo(wanted), `${kind} ${o.name}`).toBeLessThan(0.012);
    });
    expect(heads[0]!.word.getWorldPosition(new THREE.Vector3()).distanceTo(puppet.foreheads[0]!)).toBeLessThan(1e-6);
  }
});

it('never lets a crowd of ten walk in step', () => {
  for (const kind of ['walker', 'armoured', 'runner'] as const) {
    const all = Array.from({ length: 10 }, (_, i) => walk(kind, i + 1, 10).steps.filter((t) => t > 2));
    // For each pair: how often do two steps fall within a twentieth of a second of each other? By chance that is about a tenth to a fifth.
    let most = 0;
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const together = all[i]!.filter((t) => all[j]!.some((u) => Math.abs(t - u) < 0.05)).length / all[i]!.length;
        most = Math.max(most, together);
      }
    }
    expect(most, kind).toBeLessThan(0.75);
  }
});

describe('everything a zombie does', () => {
  /** Runs a performance and checks that no joint jumps, gets lost or turns into nothing. */
  function perform(kind: ZombieKind, seconds: number, at: (t: number) => Omit<PuppetInput, 'eye'>, most: number, floor: number | null) {
    const puppet = puppetOf(kind, 7);
    const { rig } = puppet.body;
    let before: THREE.Vector3[] = [];
    let fastest = 0;
    let where = '';
    let lowest = Infinity;
    for (let t = 0; t < seconds; t += STEP) {
      puppet.update({ eye: EYE, ...at(t) }, STEP);
      const matrix = new THREE.Matrix4().multiplyMatrices(puppet.group.matrix, puppet.body.root.matrix);
      const now = ['hips', 'head', 'hand_l', 'hand_r', ...(rig.has('foot_l') ? ['foot_l', 'foot_r'] : [])].map((name) => rig.at[rig.find(name)]!.clone().applyMatrix4(matrix));
      for (const p of now) expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      if (t > 0.5) now.forEach((p, i) => {
        const speed = p.distanceTo(before[i]!) / STEP;
        if (speed > fastest) [fastest, where] = [speed, `joint ${i} at ${t.toFixed(2)} s`];
      });
      lowest = Math.min(lowest, ...now.map((p) => p.y));
      before = now;
    }
    if (process.env.SHOW) console.log(kind, `fastest ${fastest.toFixed(1)} m/s (${where}), lowest ${lowest.toFixed(3)} m`);
    expect(fastest, where).toBeLessThan(most);
    if (floor !== null) expect(lowest).toBeGreaterThan(floor);
  }

  it.each(KINDS.filter((k) => k !== 'hive'))('%s is thrown back and gets up without a jump', (kind) => {
    const [flight, rise] = [0.9, ZOMBIES[kind].master ? 0.7 : 2.6];
    perform(kind, 7, (t) => {
      const time = t - 1;
      const far = Math.min(1, Math.max(0, time / flight));
      const doing: Doing = time >= 0 && time < flight + rise ? { name: 'thrown', time, flight, lasts: flight + rise, from: { x: 0, distance: 2 }, to: { x: 0, distance: 12 } } : { name: 'walking' };
      return { x: 0, distance: 2 + 10 * far - Math.max(0, time - flight - rise) * ZOMBIES[kind].speed, facing: 0, doing };
    }, 26, -0.05);
  });

  it.each(['spitter', 'brute', 'conductor'] as const)('%s attacks without a jump', (kind) => {
    const attack = ZOMBIES[kind].attack!;
    const { warning, travel } = ATTACKS[attack];
    const from = attack === 'lunge' ? 7 : ZOMBIES[kind].stopAt || 6;
    perform(kind, 6, (t) => {
      const time = t - 1;
      const leap = attack === 'lunge' ? Math.min(1, Math.max(0, (time - warning) / travel)) : 0;
      const doing: Doing = time >= 0 && time < warning + travel + 0.6 ? { name: 'attacking', kind: attack, time, from: { x: 0, distance: from } } : { name: 'walking' };
      return { x: 0, distance: from - leap * (from - 0.75), facing: 0, doing, aim: new THREE.Vector3(1.6, 1.7, 0.7) };
    }, 26, -0.05);
  });

  it('The Conductor lifts his lamp and brings it down on you without a jump, until it strikes', () => {
    const reach = { fastest: 0, highest: 0, nearest: 9 };
    const puppet = puppetOf('conductor', 4);
    let before: THREE.Vector3 | null = null;
    for (let t = 0; t < 2 + BLOW.lands; t += STEP) {
      const doing: Doing = t < 2 ? { name: 'walking' } : { name: 'smiting', time: t - 2, from: { x: 0, distance: 0.85 }, to: { x: 0, distance: 0.7 } };
      puppet.update({ x: 0, distance: 0.8, facing: 0, eye: EYE, doing }, STEP);
      const at = puppet.lamp!.at.clone();
      if (before && t > 0.5) reach.fastest = Math.max(reach.fastest, at.distanceTo(before) / STEP);
      reach.highest = Math.max(reach.highest, at.y);
      reach.nearest = Math.min(reach.nearest, at.distanceTo(EYE));
      before = at;
    }
    // High over your head first, and then right on it.
    expect(reach.highest).toBeGreaterThan(EYE.y + 0.9);
    expect(reach.nearest).toBeLessThan(0.3);
    expect(reach.fastest).toBeLessThan(45);
  });

  it.each(Object.keys(ROUTES) as Entrance[])('a walker comes in by the %s without a jump', (way) => {
    perform('walker', lastsFor(way) + 2, (t) => {
      const place = follow(way, t, { x: 0, distance: 0, height: 0 });
      const doing: Doing = t < lastsFor(way) ? { name: 'entering', way, time: t } : { name: 'walking' };
      return { ...place, facing: way === 'stairs' ? -1.4 : 1.4, doing };
    }, 14, null);
  });

  it('a runner stumbles, and a walker strikes, without a jump', () => {
    perform('runner', 5, (t) => ({ x: 0, distance: 20 - t * 3, facing: 0, doing: t > 2 && t < 2.9 ? { name: 'stumbling', time: t - 2 } : { name: 'walking' } }), 16, -0.05);
    perform('walker', 4, (t) => ({ x: 0, distance: Math.max(0.62, 3 - t * 1.2), facing: 0, doing: t > 2 ? { name: 'striking', time: (t - 2) % 1.05, hand: t < 3.05 ? 'l' : 'r', landed: (t - 2) % 1.05 > 0.55 } : { name: 'walking' } }), 18, -0.05);
  });

  it('The Hive rolls, turns either way, staggers and rears up without a jump', () => {
    // The way it turns when you type fast: back and forth, as quickly as it can.
    const turned = (t: number) => (HIVE.hurry / 1.1) * (1 - Math.cos(t * 1.1));
    perform('hive', 8, (t) => ({ x: 0, distance: 14 - t * ZOMBIES.hive.speed, facing: turned(t), doing: { name: 'walking' } }), 12, -0.08);
    for (const [by, lasts] of [[HIVE.recoil.by, HIVE.recoil.lasts], [HIVE.shoved, REEL_TIME]] as const) {
      perform('hive', 5, (t) => {
        const time = t - 2;
        const doing: Doing = time >= 0 && time < lasts ? { name: 'reeling', time, lasts, from: { x: 0, distance: 5 }, to: { x: 0, distance: 5 + by } } : { name: 'walking' };
        return { x: 0, distance: 5 + by * (1 - (1 - Math.min(1, Math.max(0, time / lasts))) ** 2), facing: 0.3 * t, doing };
      }, 14, -0.08);
    }
    perform('hive', 2 + BREACH.rears, (t) => ({ x: 0, distance: 1.55, facing: 0, doing: t > 2 ? { name: 'breaching', time: t - 2 } : { name: 'walking' } }), 14, -0.08);
  });

  it('a dead head of The Hive sinks and hangs, without a jump, while the others stay up', () => {
    const count = HIVE.turns.length;
    const heights = (dead: number | null) => {
      const puppet = puppetOf('hive', 7);
      let before: THREE.Vector3[] = [];
      let [fastest, falls] = [0, 0];
      const sum = puppet.foreheads.map(() => 0);
      for (let t = 0; t < 6; t += STEP) {
        if (dead !== null && Math.abs(t - 2) < STEP / 2) puppet.loseHead(dead);
        puppet.update({ x: 0, distance: 12 - t * ZOMBIES.hive.speed, facing: 0, eye: EYE }, STEP);
        const now = puppet.foreheads.map((f) => f.clone());
        if (t > 0.5) now.forEach((p, i) => {
          const speed = p.distanceTo(before[i]!) / STEP;
          if (i === dead) falls = Math.max(falls, speed);
          else fastest = Math.max(fastest, speed);
        });
        if (t > 4) now.forEach((p, i) => (sum[i]! += p.y));
        before = now;
      }
      if (process.env.SHOW) console.log(`dead ${dead}: others ${fastest.toFixed(1)}, it falls at ${falls.toFixed(1)} m/s`);
      expect(fastest).toBeLessThan(6);
      expect(falls).toBeLessThan(12);
      return sum.map((s) => s / (2 / STEP));
    };
    const alive = heights(null);
    expect(alive).toHaveLength(count);
    if (process.env.SHOW) console.log(alive.map((h) => h.toFixed(2)).join(' '));
    for (let dead = 0; dead < count; dead++) {
      const now = heights(dead);
      if (process.env.SHOW) console.log(dead, now.map((h, i) => (alive[i]! - h).toFixed(2)).join(' '));
      now.forEach((height, i) => {
        if (i === dead) expect(alive[i]! - height, `head ${i + 1}`).toBeGreaterThan(0.08);
        // Where it has lost its arms, it hangs lower.
        else expect(Math.abs(alive[i]! - height), `head ${i + 1} while ${dead + 1} is dead`).toBeLessThan(0.16);
      });
    }
  });
});
