import { describe, expect, it } from 'vitest';
import { levelOf } from '../src/config/levels';
import { HIVE } from '../src/config/tuning';
import { RELOADS_AT, WEAPONS, WEAPON_KINDS, type WeaponKind } from '../src/config/weapons';
import { Simulation, makeZombie, type GameEvent } from '../src/core/simulation';
import { WORDS_BY_GRADE } from '../src/typing/grades';
import { SENTENCES } from '../src/typing/wordLists';
import { Bot, STEP, seeded, watch } from './bot';

function against(words: readonly string[], weapon: WeaponKind = 'pistol', rounds = WEAPONS[weapon].rounds): Simulation {
  const sim = new Simulation(seeded(1), { weapon });
  sim.spawningOff = sim.damageOff = true;
  sim.guns.rounds[weapon] = rounds;
  sim.zombies = words.map((word, i) => makeZombie({ id: i + 1, kind: 'walker', word, distance: 14 + i * 2, x: i - 1 }));
  return sim;
}
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));
const names = (sim: Simulation) => sim.takeEvents().map((e) => e.type);
function pass(sim: Simulation, seconds: number): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds; t += STEP) (sim.update(STEP), events.push(...sim.takeEvents()));
  return events;
}
const many = (events: readonly GameEvent[], what: GameEvent['type']) => events.filter((e) => e.type === what).length;

describe('the magazines', () => {
  it('hold enough for several words, the pistol least, and it is reloaded fastest', () => {
    const { sniper, blaster, pistol } = WEAPONS;
    expect([pistol.rounds, sniper.rounds, blaster.rounds]).toEqual([63, 90, 135]);
    expect(pistol.reload).toBeLessThan(0.6 * Math.min(sniper.reload, blaster.reload));
  });

  it('are large enough for the longest word there is, and for every piece of a sentence with its spaces', () => {
    const longest = Math.max(...[...WORDS_BY_GRADE.flat(), ...SENTENCES.flat()].map((text) => text.length));
    expect(longest).toBeLessThanOrEqual(WEAPONS.pistol.rounds);
  });

  it.each(WEAPON_KINDS)('of the %s lose one round with every letter, and none with a mistake', (kind) => {
    const { rounds } = WEAPONS[kind];
    const sim = against(['graveyard'], kind);
    [...'graveyar'].forEach((letter, i) => {
      type(sim, letter);
      expect(sim.guns.left).toBe(rounds - i - 1);
    });
    type(sim, 'x');
    expect(sim.guns.left).toBe(rounds - 8);
    expect(names(sim)).toEqual([...Array<string>(8).fill('shot'), 'misfire']);
  });
});

describe('a reload', () => {
  it('comes first when a word needs more rounds than there are, and nothing is fired by itself afterwards', () => {
    // Eight letters and six rounds.
    const sim = against(['graveyar'], 'pistol', 6);
    type(sim, 'grave');
    expect(names(sim)).toEqual(['reload']);
    expect(sim.guns.left).toBe(6);
    const during = pass(sim, WEAPONS.pistol.reload + 1);
    expect(during.map((e) => e.type)).toEqual(['reloaded']);
    expect(sim.guns.left).toBe(63);
    // The next key fires, and takes along what you had typed.
    type(sim, 'y');
    const after = [...sim.takeEvents(), ...pass(sim, 0.4)];
    expect(many(after, 'shot')).toBe(6);
    type(sim, 'a');
    expect(sim.kills).toBe(0);
    type(sim, 'r');
    expect(sim.kills).toBe(1);
    expect(sim.guns.left).toBe(63 - 8);
  });

  it('keeps the last letter for you: it kills when you press it, never later', () => {
    const sim = against(['tomb', 'zoo'], 'pistol', 3);
    type(sim, 'tom');
    expect(sim.waiting).toBe(true);
    // Neither the right key nor a wrong one does anything, or counts as a mistake.
    type(sim, 'bz');
    expect(names(sim)).toEqual(['reload', 'notReady', 'notReady']);
    expect([sim.typing.wrong, sim.typing.correct, sim.score.combo]).toEqual([0, 3, 1]);
    pass(sim, WEAPONS.pistol.reload + 0.1);
    expect([sim.kills, sim.waiting]).toEqual([0, false]);
    type(sim, 'b');
    expect(sim.kills).toBe(1);
    expect(many(sim.takeEvents(), 'shot')).toBe(4);
  });

  it('starts right after a kill when hardly anything is left', () => {
    // Ten letters and twelve rounds.
    const sim = against(['graveyards'], 'pistol', 12);
    type(sim, 'graveyards');
    expect(sim.kills).toBe(1);
    expect(names(sim).slice(-2)).toEqual(['reload', 'killed'].reverse());
    expect(sim.guns.reloading).toBe(0);
  });

  it('starts right after a kill when the next zombie needs more than there is', () => {
    const enough = against(['dead', 'graveyar'], 'pistol', 12);
    type(enough, 'dead');
    expect(enough.guns.ready).toBe(true);
    const short = against(['dead', 'graveyar'], 'pistol', 11);
    type(short, 'dead');
    expect(short.guns.ready).toBe(false);
  });

  it('does not come while the same zombie still has a word that fits', () => {
    const sim = against([], 'pistol', 9);
    sim.zombies = [makeZombie({ id: 1, kind: 'armoured', word: 'iron', distance: 9, coming: ['bone'] })];
    type(sim, 'iron');
    expect([sim.guns.left, sim.guns.ready]).toEqual([5, true]);
    type(sim, 'bone');
    expect([sim.kills, sim.guns.ready]).toEqual([1, false]);
  });

  it('comes by itself when you do not shoot and few are left', () => {
    for (const [left, reloads] of [[4, 1], [7, 1], [8, 0], [63, 0]] as const) {
      const sim = against(['dead'], 'pistol', left);
      expect(many(pass(sim, RELOADS_AT.rest - 0.1), 'reload'), `${left} left`).toBe(0);
      expect(many(pass(sim, 0.2), 'reload'), `${left} left`).toBe(reloads);
    }
    // But never in the middle of a word that can still be finished.
    const sim = against(['dead'], 'pistol', 6);
    type(sim, 'de');
    expect(many(pass(sim, 4), 'reload')).toBe(0);
  });

  it('wastes no round on someone who is gone by the time the gun is ready', () => {
    const sim = against(['graveyard', 'zoo'], 'pistol', 5);
    type(sim, 'grave');
    sim.kill(1);
    pass(sim, WEAPONS.pistol.reload + 0.1);
    sim.takeEvents();
    type(sim, 'zoo');
    expect(many(sim.takeEvents(), 'shot')).toBe(3);
    expect([sim.kills, sim.guns.left]).toEqual([2, 60]);
  });

  it('can be avoided with another gun, and is lost when you put the gun away', () => {
    const sim = against(['graveyard'], 'pistol', 5);
    type(sim, 'grave');
    pass(sim, 0.5);
    sim.takeWeapon('blaster');
    expect(sim.guns.ready).toBe(true);
    // Still nothing without a key.
    expect(many(pass(sim, 0.5), 'shot')).toBe(0);
    type(sim, 'yard');
    expect([sim.kills, sim.guns.left]).toEqual([1, 135 - 9]);
    sim.takeWeapon('pistol');
    expect([sim.guns.left, sim.guns.reloading]).toEqual([5, null]);
    // It has not enough for what you are typing, so it is reloaded at once.
    sim.zombies = [makeZombie({ id: 5, kind: 'walker', word: 'darkness', distance: 9 })];
    sim.takeWeapon('blaster');
    type(sim, 'da');
    sim.takeWeapon('pistol');
    expect(sim.guns.reloading).toBe(0);
  });

  it('fills the gun up between two levels', () => {
    let begun = 0;
    watch(11, levelOf(1).zombies + levelOf(2).zombies + 1, (sim) => {
      if (!sim.takeEvents().some((e) => e.type === 'level')) return;
      begun++;
      expect([sim.guns.left, sim.guns.ready]).toEqual([sim.guns.holds, true]);
    });
    expect(begun).toBe(3);
  });

  it('does not change what a shield needs: it is raised meanwhile too', () => {
    const sim = against(['graveyard'], 'pistol', 5);
    sim.zombies.push(makeZombie({ id: 9, kind: 'spitter', word: 'vomit', distance: 12, x: 1, attackIn: 0.02 }));
    type(sim, 'gr');
    pass(sim, 0.1);
    type(sim, sim.shield!.word.text);
    expect([sim.shield!.up, sim.guns.ready]).toEqual([true, false]);
    // And you are back at your word.
    expect(sim.locked?.text).toBe('graveyard');
  });
});

describe('over whole runs', () => {
  it.each(WEAPON_KINDS)('with the %s every shot and every kill belongs to a key, and no gun runs dry in the middle of a word', (kind) => {
    for (const wpm of [35, 70, 110]) {
      const sim = new Simulation(seeded(wpm * 7919), { weapon: kind });
      const bot = new Bot(sim, seeded(wpm * 31), { wpm, shields: true });
      sim.damageOff = true;
      let [sinceKey, reloads] = [0, 0];
      const look = (byKey: boolean) => {
        for (const event of sim.takeEvents()) {
          if (event.type === 'shot') {
            // What had to wait follows the key within a blink.
            expect(sinceKey).toBeLessThan(0.9);
            if (event.final) expect(byKey).toBe(true);
          }
          if (event.type === 'killed' && event.by === 'shot') expect(byKey).toBe(true);
          if (event.type !== 'reload') continue;
          reloads++;
          // In a fight it comes only when hardly anything is left, or too little for the next word.
          if (sim.zombies.length > 0) expect(sim.guns.left).toBeLessThan(Math.max(RELOADS_AT.idle * WEAPONS[kind].rounds + 1, 21));
        }
        expect(sim.guns.left).toBeGreaterThanOrEqual(0);
        if (sim.guns.left === 0) expect(sim.guns.reloading).not.toBeNull();
      };
      while ((sim.kills < 60 || reloads < 4) && sim.time < 900) {
        const before = sim.typing.keys.length;
        bot.play();
        if (sim.typing.keys.length > before) sinceKey = 0;
        look(true);
        sim.update(STEP);
        sinceKey += STEP;
        look(false);
      }
      expect(sim.kills).toBeGreaterThanOrEqual(60);
      expect(reloads).toBeGreaterThan(3);
    }
  });

  it('The Hive waits a little for your gun', () => {
    const sim = against([], 'sniper');
    const rears = (reloading: boolean) => {
      sim.zombies = [makeZombie({ id: 1, kind: 'hive', distance: 1.8, doing: { name: 'breaching', time: 0 }, words: Array.from({ length: HIVE.turns.length }, (_, head) => ({ text: 'dead', typed: 0, head })) })];
      sim.guns.reloading = reloading ? 0 : null;
      pass(sim, 0.5);
      const { doing } = sim.zombies[0]!;
      return doing.name === 'breaching' ? doing.time : NaN;
    };
    expect(rears(true)).toBeLessThan(0.5 * rears(false));
  });
});
