import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GUN, PLAYER } from '../src/config/tuning';
import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../src/config/weapons';
import { bendArm } from '../src/player/hands';
import { RELOADS, Reload, type Mark } from '../src/player/reload';
import { loadedNow } from '../src/ui/hologram';

type Four = [number, number, number, number];
type Three = [number, number, number];
interface Saved { wrist: { at: Three; turn: Four }; fingers: Record<string, Four>; left: { wrist: { at: Three; turn: Four }; fingers: Record<string, Four> }; pull: Three; muzzle: Three }
const arsenal = JSON.parse(readFileSync('public/assets/weapon/arsenal.json', 'utf8')) as { rest: Record<string, { at: Three; turn: Four }>; weapons: Record<WeaponKind, Saved> };

/** The bones of a model file, without a browser. */
function nodesOf(file: string): { name: string; rotation?: Four; translation?: Three }[] {
  const data = readFileSync(`public/assets/weapon/${file}`);
  return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8')).nodes;
}

describe('the three guns', () => {
  it('are a sniper rifle, a laser and a pistol, and nothing else', () => {
    expect(WEAPON_KINDS).toEqual(['sniper', 'blaster', 'pistol']);
    expect(Object.keys(arsenal.weapons).sort()).toEqual([...WEAPON_KINDS].sort());
    expect(WEAPON_KINDS.filter((kind) => WEAPONS[kind].lens)).toEqual(['sniper']);
  });

  it('each have a hand that fits', () => {
    for (const kind of WEAPON_KINDS) {
      const { wrist, fingers } = arsenal.weapons[kind];
      expect(Object.keys(fingers)).toHaveLength(15);
      expect(Object.keys(fingers).every((name) => name.startsWith('R_'))).toBe(true);
      // The wrist is right behind the fist, which is the origin.
      expect(Math.hypot(...wrist.at), kind).toBeLessThan(0.14);
      expect(Math.hypot(...wrist.turn)).toBeCloseTo(1, 3);
    }
  });

  it('are held with both hands', () => {
    for (const kind of WEAPON_KINDS) {
      const { left, pull } = arsenal.weapons[kind];
      expect(Object.keys(left.fingers)).toHaveLength(15);
      expect(Object.keys(left.fingers).every((name) => name.startsWith('L_'))).toBe(true);
      expect(pull).toHaveLength(3);
      // From the left, or below.
      expect(left.wrist.at[0], kind).toBeLessThan(0.01);
    }
    // Far forward on the rifle, around the other hand on the pistol.
    expect(arsenal.weapons.sniper.left.wrist.at[2]).toBeLessThan(-0.25);
    expect(Math.hypot(...arsenal.weapons.pistol.left.wrist.at)).toBeLessThan(0.16);
  });

  it('bend fingers like fingers: the saved turns belong to the bones of the model', () => {
    const bones = new Map(nodesOf('arms.glb').map((node) => [node.name, node]));
    const angle = (a: Four, b: Four) => new THREE.Quaternion(...a).angleTo(new THREE.Quaternion(...b));
    for (const kind of WEAPON_KINDS) {
      const { fingers, left } = arsenal.weapons[kind];
      for (const [name, turn] of Object.entries({ ...fingers, ...left.fingers })) expect(angle(turn, bones.get(name)!.rotation!), `${kind} ${name}`).toBeLessThan(1.75);
    }
    // An elbow lies where its parent bone and the saved places say it lies.
    for (const [arm, elbow] of [['L_arm_02', 'L_elbow_03'], ['R_arm_025', 'R_elbow_026']] as const) {
      const from = arsenal.rest[arm]!;
      const at = new THREE.Vector3(...bones.get(elbow)!.translation!).applyQuaternion(new THREE.Quaternion(...from.turn)).add(new THREE.Vector3(...from.at));
      expect(at.distanceTo(new THREE.Vector3(...arsenal.rest[elbow]!.at))).toBeLessThan(0.002);
    }
  });

  it('rest a rifle against your shoulder, with its rear end out of view', () => {
    const spec = WEAPONS.sniper;
    const height = Math.tan((PLAYER.fov * Math.PI) / 360);
    const [front, back] = [arsenal.weapons.sniper.muzzle[2], 0.265];
    let hidden = 0;
    const steps = 200;
    for (let i = 0; i < steps; i++) {
      const along = front + ((back - front) * (i + 0.5)) / steps;
      const z = spec.hip[2] + along * spec.size;
      const x = spec.hip[0];
      const y = spec.hip[1] + 0.05 * spec.size;
      const seen = z < -0.05 && x / -z < (height * 16) / 9 && -y / -z < height;
      if (!seen) hidden++;
    }
    expect(hidden / steps).toBeGreaterThan(0.17);
    expect(hidden / steps).toBeLessThan(0.4);
    // It turns around the stock.
    expect(spec.pivot[2]).toBeGreaterThan(0.2);
  });

  it('keep the middle and the right side of the view free', () => {
    for (const kind of WEAPON_KINDS) {
      const { hip } = WEAPONS[kind];
      expect(hip[0], kind).toBeGreaterThan(0.1);
      expect(hip[1], kind).toBeLessThan(-0.15);
    }
  });
});

describe('an arm', () => {
  const reach = (wrist: THREE.Vector3, shoulder = new THREE.Vector3(0.2, -0.33, 0.1)) =>
    ({ ...bendArm(shoulder, wrist, 0.318, 0.321, new THREE.Vector3(0.75, -1, 0.1), { elbow: new THREE.Vector3(), shoulder: new THREE.Vector3() }), wrist });

  it.each([[0.2, -0.2, -0.3], [0.15, -0.2, -0.1], [-0.4, 0.2, -0.9], [0.2, -0.33, 0.05]])('keeps its length when it reaches for %d, %d, %d', (x, y, z) => {
    const { elbow, shoulder, wrist } = reach(new THREE.Vector3(x, y, z));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.318, 3);
    if (wrist.distanceTo(shoulder) > 0.03) expect(elbow.distanceTo(wrist)).toBeCloseTo(0.321, 2);
  });

  it('points its elbow down and out', () => {
    const { elbow, shoulder } = reach(new THREE.Vector3(0.16, -0.2, -0.3));
    expect(elbow.y).toBeLessThan(shoulder.y);
    expect(elbow.x).toBeGreaterThan(shoulder.x);
  });
});

describe('a reload', () => {
  /** Lives through one from beginning to end, and calls `each` with every picture. */
  const run = (kind: WeaponKind, dt: number, each: (reload: Reload, time: number) => void = () => {}) => {
    const reload = new Reload();
    const marks: Mark[] = [];
    reload.update(kind, null);
    for (let time = 0; time < WEAPONS[kind].reload; time += dt) {
      marks.push(...reload.update(kind, time));
      each(reload, time);
    }
    reload.update(kind, null);
    return { reload, marks };
  };

  it.each([1 / 12, 1 / 30, 1 / 144])('has every part of it once and in order, at steps of %d', (dt) => {
    expect(run('sniper', dt).marks).toEqual(['release', 'out', 'in', 'back', 'forward']);
    expect(run('blaster', dt).marks).toEqual(['release', 'out', 'in', 'reset']);
    // The slide never locks back, so there is nothing to pull.
    expect(run('pistol', dt).marks).toEqual(['release', 'out', 'in']);
  });

  it.each(WEAPON_KINDS)('of the %s is over before the gun can shoot again', (kind) => {
    const { gun, hand, marks, ready } = RELOADS[kind];
    const { reload } = WEAPONS[kind];
    expect(gun.at(-1)!.t).toBeLessThan(reload);
    expect(hand.at(-1)!.t + hand.at(-1)!.takes).toBeLessThan(reload);
    expect(hand.at(-1)!.to).toBe('hold');
    expect(marks.at(-1)![0]).toBeLessThan(ready);
    // Your eye needs a moment to get back to the sight.
    expect(ready).toBeLessThan(reload - 0.3);
  });

  it.each(WEAPON_KINDS)('of the %s moves all the time, and nothing ever jumps', (kind) => {
    const dt = 1 / 120;
    let before: number[] | null = null;
    let last = { to: 'hold', share: 1 };
    let still = 0;
    let longest = 0;
    const { reload } = run(kind, dt, (now) => {
      const pose = [...now.at, ...now.turn];
      if (before) {
        const step = pose.map((value, i) => Math.abs(value - before![i]!));
        expect(Math.max(...step.slice(0, 3))).toBeLessThan(0.02);
        expect(Math.max(...step.slice(3))).toBeLessThan(0.13);
        const { hand } = now;
        // It only sets out for the next place once it has arrived.
        if (hand.to !== last.to) expect([hand.from, last.share > 0.98]).toEqual([last.to, true]);
        still = Math.max(...step) < 1e-5 && hand.share === last.share ? still + dt : 0;
        longest = Math.max(longest, still);
      }
      before = pose;
      last = { to: now.hand.to, share: now.hand.share };
    });
    expect(longest).toBeLessThan(0.25);
    expect([...reload.at, ...reload.turn]).toEqual([0, 0, 0, 0, 0, 0]);
    expect([reload.magazine, reload.lowered, reload.hand.to]).toEqual(['gun', false, 'hold']);
  });

  it.each(WEAPON_KINDS)('of the %s takes the old magazine out and puts a new one in', (kind) => {
    const seen: string[] = [];
    run(kind, 1 / 120, ({ magazine }) => seen.at(-1) !== magazine && seen.push(magazine));
    // Only the big box is pulled out by hand. The others fall or fly.
    expect(seen).toEqual(kind === 'sniper' ? ['gun', 'hand', 'gone', 'hand', 'gun'] : ['gun', 'gone', 'hand', 'gun']);
  });

  it('starts anew when you come back to a gun you put away', () => {
    const reload = new Reload();
    for (let time = 0; time < 1; time += 0.02) reload.update('sniper', time);
    for (let time = 0; time < 0.3; time += 0.02) reload.update('pistol', time);
    const marks: Mark[] = [];
    for (let time = 0; time < 1; time += 0.02) marks.push(...reload.update('sniper', time));
    expect(marks).toEqual(['release', 'out']);
  });

  it('has all the parts that move in the models', () => {
    const parts = { sniper: ['magazine', 'bolt', 'catch'], blaster: ['cell', 'lid', 'eject', 'reset', 'focus', 'focus2'], pistol: ['magazine', 'slide', 'trigger'] };
    for (const kind of WEAPON_KINDS) {
      expect(nodesOf(`${kind}.glb`).map(({ name }) => name), kind).toEqual(expect.arrayContaining(parts[kind]));
      expect(Math.hypot(...arsenal.weapons[kind].pull), kind).toBeCloseTo(1, 3);
    }
  });

  it('is shortest with the pistol, which also holds the least', () => {
    const [sniper, blaster, pistol] = WEAPON_KINDS.map((kind) => WEAPONS[kind]);
    expect(new Set([sniper!.rounds, blaster!.rounds, pistol!.rounds]).size).toBe(3);
    expect(pistol!.rounds).toBeLessThan(Math.min(sniper!.rounds, blaster!.rounds));
    expect(pistol!.reload).toBeLessThan(Math.min(sniper!.reload, blaster!.reload) / 1.8);
  });
});

describe('the hologram of the magazine', () => {
  it('shows exactly what the gun holds while it can shoot', () => {
    expect(loadedNow({ kind: 'pistol', left: 5, holds: 12, reloading: null })).toEqual({ count: 5, gone: 0, progress: null });
  });

  it.each(WEAPON_KINDS)('empties and fills up in time with the reload of the %s', (kind) => {
    const { rounds: holds, reload } = WEAPONS[kind];
    const at = (time: number) => loadedNow({ kind, left: 3, holds, reloading: time });
    const out = RELOADS[kind].marks.find(([, mark]) => mark === 'out')![0];
    const into = RELOADS[kind].marks.find(([, mark]) => mark === 'in')![0];
    // A magazine that is changed early still has rounds in it until it is out.
    expect(at(out - 0.01)).toMatchObject({ count: 3, gone: 0 });
    expect(at((out + into) / 2).count).toBe(0);
    expect(at(into)).toMatchObject({ count: 0, gone: 0 });
    let before = 0;
    for (let time = into; time < reload; time += 0.01) {
      expect(at(time).count).toBeGreaterThanOrEqual(before);
      before = at(time).count;
    }
    // Full at the very moment it can shoot again.
    expect(before).toBe(holds);
  });
});

describe('changing weapons', () => {
  it('is quick', () => {
    for (const kind of WEAPON_KINDS) expect(GUN.stowTime + WEAPONS[kind].draw, kind).toBeLessThan(0.65);
  });
});
