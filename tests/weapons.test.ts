import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GUN, PLAYER } from '../src/config/tuning';
import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../src/config/weapons';
import { bendArm } from '../src/player/hands';
import { Reload, type LeftHand } from '../src/player/reload';

type Four = [number, number, number, number];
type Three = [number, number, number];
interface Saved { wrist: { at: Three; turn: Four }; fingers: Record<string, Four>; left: { wrist: { at: Three; turn: Four }; fingers: Record<string, Four> }; well: Three; muzzle: Three }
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
      const { left, well } = arsenal.weapons[kind];
      expect(Object.keys(left.fingers)).toHaveLength(15);
      expect(Object.keys(left.fingers).every((name) => name.startsWith('L_'))).toBe(true);
      expect(well).toHaveLength(3);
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
  const run = (dt: number, hurryAt = Infinity) => {
    const reload = new Reload();
    const hand: LeftHand = { hold: 1, pouch: 0, well: 0 };
    const steps: string[] = [];
    let time = 0;
    reload.begin(1.2);
    let before = 1;
    while (reload.busy) {
      if (time >= hurryAt) reload.hurry();
      const step = reload.update(dt);
      if (step) steps.push(step);
      time += dt;
      reload.leftHand(hand);
      expect(hand.hold + hand.pouch + hand.well).toBeCloseTo(1, 5);
      expect(Math.min(hand.hold, hand.pouch, hand.well)).toBeGreaterThanOrEqual(0);
      // The hand never jumps.
      expect(Math.abs(hand.hold - before)).toBeLessThan(dt * 14);
      before = hand.hold;
    }
    return { steps, time, reload, hand };
  };

  it.each([1 / 30, 1 / 60, 1 / 144])('takes the old cell out, then puts the new one in, at steps of %d', (dt) => {
    const { steps, time, hand, reload } = run(dt);
    expect(steps).toEqual(['out', 'in']);
    expect(time).toBeCloseTo(1.2, 1);
    expect(hand.hold).toBe(1);
    expect(reload.tilt).toBe(0);
  });

  it('is done in a hurry when you go on typing, with the gun pointing forwards at once', () => {
    const { time, steps } = run(1 / 144, 0.4);
    expect(time).toBeLessThan(0.75);
    expect(steps).toEqual(['out', 'in']);
    const reload = new Reload();
    reload.begin(1.2);
    for (let t = 0; t < 0.5; t += 0.01) reload.update(0.01);
    expect(reload.tilt).toBeGreaterThan(0.9);
    reload.hurry();
    for (let t = 0; t < 0.085; t += 0.01) reload.update(0.01);
    expect(reload.tilt).toBe(0);
  });

  it('comes after a few words, and is shorter than the time between two waves', () => {
    for (const kind of WEAPON_KINDS) {
      const { reload } = WEAPONS[kind];
      expect(reload.shots).toBeGreaterThan(8);
      expect(reload.seconds).toBeLessThan(1.5);
    }
  });
});

describe('changing weapons', () => {
  it('is quick', () => {
    for (const kind of WEAPON_KINDS) expect(GUN.stowTime + WEAPONS[kind].draw, kind).toBeLessThan(0.65);
  });
});
