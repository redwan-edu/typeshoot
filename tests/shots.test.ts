import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PLAYER } from '../src/config/tuning';
import { WEAPONS, WEAPON_KINDS } from '../src/config/weapons';
import { Casings } from '../src/effects/casings';
import { Shots, flightTime, shotLight } from '../src/effects/shots';
import { seeded } from './puppets';

const guns = WEAPON_KINDS.map((kind) => [kind, WEAPONS[kind].shot] as const);
const FROM = new THREE.Vector3(0.1, 1.7, -0.6);

describe('what the guns fire', () => {
  it('is something else for each: one slug, three bolts, one bullet', () => {
    expect(guns.map(([, { kind }]) => kind)).toEqual(['slug', 'bolts', 'bullet']);
    expect(guns.map(([, { burst }]) => burst)).toEqual([1, 3, 1]);
    // Only the pistol throws out an empty case with every shot.
    expect(guns.map(([kind]) => WEAPONS[kind].brass)).toEqual([false, false, true]);
  });

  it.each(guns)('of the %s flies, lands once for each piece, and is gone', (_, look) => {
    for (const far of [0.8, 6, 28]) for (const strong of [false, true]) {
      const shots = new Shots(new THREE.Scene(), seeded(4));
      const landed: [number, number][] = [];
      const to = FROM.clone().add(new THREE.Vector3(0, 0, -far));
      let time = 0;
      shots.fire(FROM, to, strong, look, (piece, at) => {
        landed.push([piece, time]);
        expect(at.distanceTo(to)).toBeLessThan(0.3);
      });
      expect(shotLight.uShotTo.value.distanceTo(to)).toBe(0);
      for (; time < 1.2; time += 1 / 144) shots.update(FROM, 1 / 144, 1, 900);
      expect(landed.map(([piece]) => piece)).toEqual(Array.from({ length: look.burst }, (_, i) => i));
      // No later than the time it needs, plus a frame.
      expect(landed[0]![1]).toBeLessThanOrEqual(flightTime(far, look, strong) + 2 / 144);
      expect(landed.at(-1)![1]).toBeLessThan(0.22);
      expect(shots.count).toBe(0);
      expect(shots.light.intensity).toBeLessThan(0.01);
    }
  });

  it('is never a line from the gun to the zombie: each piece is much shorter than its way', () => {
    for (const [kind, look] of guns) expect(look.length * 1.4, kind).toBeLessThan(2.6);
  });

  it('never piles up, however fast you type', () => {
    const shots = new Shots(new THREE.Scene(), seeded(4));
    for (let i = 0; i < 200; i++) shots.fire(FROM, new THREE.Vector3(0, 1.6, -9), i % 6 === 5, guns[1]![1], () => {});
    expect(shots.count).toBeLessThanOrEqual(36);
  });
});

describe('cartridges', () => {
  it('jump out to the right, land on the walkway and disappear', () => {
    const casings = new Casings(new THREE.Scene(), seeded(2));
    const [at, matrix] = [new THREE.Vector3(), new THREE.Matrix4()];
    casings.eject(new THREE.Vector3(0.1, 1.75, 1), new THREE.Quaternion());
    let lowest = Infinity;
    let furthest = 0;
    for (let t = 0; t < 1.4; t += 1 / 60) {
      casings.update(1 / 60);
      expect(casings.mesh.count).toBe(1);
      casings.mesh.getMatrixAt(0, matrix);
      at.setFromMatrixPosition(matrix);
      lowest = Math.min(lowest, at.y);
      furthest = Math.max(furthest, at.x);
    }
    expect(furthest).toBeGreaterThan(0.6);
    expect(lowest).toBeGreaterThan(PLAYER.walkwayHeight);
    expect(lowest).toBeLessThan(PLAYER.walkwayHeight + 0.05);
    for (let t = 0; t < 0.3; t += 1 / 60) casings.update(1 / 60);
    expect(casings.mesh.visible).toBe(false);
    for (let i = 0; i < 60; i++) casings.eject(new THREE.Vector3(0, 1.7, 1), new THREE.Quaternion());
    casings.update(1 / 60);
    expect(casings.mesh.count).toBeLessThanOrEqual(12);
    casings.clear();
    expect(casings.mesh.visible).toBe(false);
  });
});
