import { describe, expect, it } from 'vitest';
import { levelOf } from '../src/config/levels';
import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../src/config/weapons';
import { Simulation, makeZombie, type GameEvent } from '../src/core/simulation';
import { STEP, seeded, watch } from './bot';

const LONG = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz';
function against(words: readonly string[], weapon: WeaponKind = 'pistol'): Simulation {
  const sim = new Simulation(seeded(1), { weapon });
  sim.spawningOff = sim.damageOff = true;
  sim.zombies = words.map((word, i) => makeZombie({ id: i + 1, kind: 'walker', word, distance: 14 + i * 2, x: i - 1 }));
  return sim;
}
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));
function pass(sim: Simulation, seconds: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) (sim.update(STEP), events.push(...sim.takeEvents()));
  return events;
}
const shots = (events: readonly GameEvent[]) => events.filter((e) => e.type === 'shot').length;

describe('the magazines', () => {
  it('hold a different number of rounds, the pistol fewest, and it is reloaded fastest', () => {
    const { sniper, blaster, pistol } = WEAPONS;
    expect(new Set(WEAPON_KINDS.map((kind) => WEAPONS[kind].rounds)).size).toBe(3);
    expect(pistol.rounds).toBeLessThan(Math.min(sniper.rounds, blaster.rounds));
    expect(pistol.reload).toBeLessThan(0.6 * Math.min(sniper.reload, blaster.reload));
  });

  it.each(WEAPON_KINDS)('lose one round with every letter, and the empty %s reloads by itself', (kind) => {
    const { rounds, reload } = WEAPONS[kind];
    const sim = against([LONG], kind);
    for (let i = 1; i < rounds; i++) {
      type(sim, LONG[i - 1]!);
      expect(sim.guns.left).toBe(rounds - i);
      expect(sim.guns.ready).toBe(true);
    }
    // A mistake costs nothing.
    sim.typeLetter(LONG[rounds] === 'z' ? 'q' : 'z');
    expect(sim.guns.left).toBe(1);
    sim.takeEvents();
    type(sim, LONG[rounds - 1]!);
    expect(sim.takeEvents().map((e) => e.type)).toEqual(['shot', 'reload']);
    expect(sim.guns.left).toBe(0);
    expect(pass(sim, reload - 0.1).some((e) => e.type === 'reloaded')).toBe(false);
    expect(pass(sim, 0.2).some((e) => e.type === 'reloaded')).toBe(true);
    expect(sim.guns.left).toBe(rounds);
  });

  it('never stop you from typing: what you type while reloading is fired as soon as the gun is ready, and kills then', () => {
    const sim = against(['abcdefghijklmn', 'zoo']);
    type(sim, 'abcdefghijkl');
    expect(shots(sim.takeEvents())).toBe(12);
    type(sim, 'mn');
    // The word is typed and out of your way, but the zombie is still there.
    expect(sim.target).toBeNull();
    expect(sim.targets().map((t) => t.word.text)).toEqual(['zoo']);
    type(sim, 'zo');
    expect(sim.kills).toBe(0);
    expect(sim.typing.wrong).toBe(0);
    const during = pass(sim, WEAPONS.pistol.reload - 0.1);
    expect(shots(during)).toBe(0);
    const after = pass(sim, 0.5);
    expect(shots(after)).toBe(4);
    expect(sim.kills).toBe(1);
    expect(sim.guns.left).toBe(12 - 4);
    type(sim, 'o');
    expect(sim.kills).toBe(2);
  });

  it('waste no round on someone who is gone by the time the gun is ready', () => {
    const sim = against(['abcdefghijkl', 'zoo']);
    type(sim, 'abcdefghijkl');
    type(sim, 'zoo');
    sim.takeEvents();
    sim.zombies = [];
    const events = pass(sim, WEAPONS.pistol.reload + 0.4);
    expect(shots(events)).toBe(0);
    expect(sim.guns.left).toBe(12);
  });

  it('belong to each gun: another one can shoot at once, and the empty one still has to be reloaded later', () => {
    const sim = against([LONG]);
    type(sim, LONG.slice(0, 14));
    expect(sim.guns.ready).toBe(false);
    pass(sim, 0.5);
    sim.takeWeapon('blaster');
    expect(sim.guns.ready).toBe(true);
    const events = pass(sim, 0.3);
    expect(shots(events)).toBe(2);
    expect(sim.guns.left).toBe(WEAPONS.blaster.rounds - 2);
    sim.takeWeapon('pistol');
    expect(sim.guns.reloading).toBe(0);
    pass(sim, WEAPONS.pistol.reload + 0.05);
    expect(sim.guns.left).toBe(12);
    sim.takeWeapon('blaster');
    expect(sim.guns.left).toBe(WEAPONS.blaster.rounds - 2);
  });

  it('are full again when the next level begins', () => {
    let begun = 0;
    watch(11, levelOf(1).zombies + levelOf(2).zombies + 1, (sim) => {
      if (!sim.takeEvents().some((e) => e.type === 'level')) return;
      begun++;
      expect(sim.guns.left).toBe(sim.guns.holds);
      expect(sim.guns.ready).toBe(true);
    });
    expect(begun).toBe(3);
  });

  it('keep the canister there until the last shot has hit it', () => {
    const sim = against(['abcdefghijkl']);
    sim.powers.canister = { kind: 'freeze', word: { text: 'under', typed: 0, head: 0 }, x: 1.3, distance: 6.6, time: 12, leaving: 0 };
    type(sim, 'abcdefghijkl');
    type(sim, 'under');
    pass(sim, WEAPONS.pistol.reload - 0.1);
    expect(sim.canister).not.toBeNull();
    pass(sim, 0.6);
    expect(sim.canister).toBeNull();
    expect(sim.powers.frozen).toBeGreaterThan(0);
  });

  it('do not change what a shield needs: it is raised with an empty gun too', () => {
    const sim = against(['abcdefghijkl']);
    sim.zombies.push(makeZombie({ id: 9, kind: 'spitter', word: 'vomit', distance: 12, x: 1, attackIn: 0.02 }));
    type(sim, 'abcdefghijkl');
    pass(sim, 0.1);
    type(sim, sim.shield!.word.text);
    expect(sim.shield!.up).toBe(true);
    expect(sim.guns.ready).toBe(false);
  });
});
