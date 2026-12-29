import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { BREACH, DEATH, HIVE, PLAYER, POISON, STRIKES, SWIPE } from '../src/config/tuning';
import { Simulation, makeZombie, type GameEvent, type Glob, type Zombie } from '../src/core/simulation';
import { Dying, type Moment } from '../src/player/dying';
import { Barricade } from '../src/world/barricade';
import { joined } from '../src/core/shield';
import { escape } from '../src/world/dangerMarks';
import { heave } from '../src/zombies/hive';
import { Bot, STEP, seeded } from './bot';

type Of<T extends GameEvent['type']> = Extract<GameEvent, { type: T }>;
const all = <T extends GameEvent['type']>(events: readonly GameEvent[], what: T) => events.filter((e): e is Of<T> => e.type === what);

/** The Hive alone on the platform, this far away. */
function facing(distance: number, seed = 5): { sim: Simulation; hive: Zombie } {
  const sim = new Simulation(seeded(seed));
  sim.spawningOff = true;
  sim.skipTo(5);
  sim.spawn('hive', 'tunnel');
  const hive = sim.zombies[0]!;
  hive.distance = distance;
  hive.attackIn = 0.5;
  return { sim, hive };
}
function run(sim: Simulation, seconds: number, each?: (t: number) => void): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds && !sim.dead; t += STEP) {
    each?.(t);
    sim.update(STEP);
    events.push(...sim.takeEvents());
  }
  return events;
}
const type = (sim: Simulation, text: string) => [...text].forEach((c) => sim.typeLetter(c));

describe('The Hive on its way to you', () => {
  it('turns all the time, and always shows you words to type', () => {
    const { sim, hive } = facing(18);
    sim.damageOff = true;
    let [turned, fewest] = [0, 99];
    let before = hive.facing;
    run(sim, 20, () => {
      turned += Math.abs(Math.atan2(Math.sin(hive.facing - before), Math.cos(hive.facing - before)));
      before = hive.facing;
      fewest = Math.min(fewest, sim.targets().length);
    });
    expect(turned).toBeGreaterThan(Math.PI * 2);
    expect(fewest).toBeGreaterThanOrEqual(HIVE.shows);
  });

  it('brings its last living head round to you, wherever it is', () => {
    for (let head = 0; head < HIVE.turns.length; head++) {
      const { sim, hive } = facing(16);
      sim.damageOff = true;
      hive.words = hive.words.filter((w) => w.head === head);
      run(sim, Math.PI / HIVE.hurry + 1);
      let unseen = 0;
      run(sim, 6, () => sim.targets().length === 0 && (unseen += STEP));
      expect(unseen, `head ${head + 1}`).toBe(0);
    }
  });

  it('throws more poison at once the closer it is, and never more than four', () => {
    let before = 0;
    for (const { within, lumps } of [...POISON.volleys].reverse()) {
      const { sim } = facing(within - 0.3);
      sim.damageOff = true;
      const [volley] = all(run(sim, 1), 'gathers');
      expect(volley!.globs).toHaveLength(lumps);
      expect(lumps).toBeGreaterThan(before);
      // Each comes from another body, and down on another part of the walkway.
      expect(new Set(volley!.globs.map((g) => g.head)).size).toBe(lumps);
      expect(new Set(volley!.globs.map((g) => g.x)).size).toBe(lumps);
      before = lumps;
    }
    expect(before).toBe(4);
  });

  it('only throws with bodies that are still alive', () => {
    const { sim, hive } = facing(4);
    sim.damageOff = true;
    hive.words = hive.words.filter((w) => w.head === 2 || w.head === 7);
    const [volley] = all(run(sim, 1), 'gathers');
    expect(volley!.globs.map((g) => g.head).sort()).toEqual([2, 7]);
  });

  it('costs one health for a whole volley, and nothing if you step out of the way', () => {
    const { sim } = facing(6);
    const events = run(sim, 0.5 + POISON.warning + POISON.travel + 0.4);
    expect(all(events, 'gathers')[0]!.globs).toHaveLength(3);
    expect(all(events, 'splashed')).toHaveLength(3);
    expect(sim.strikes).toBe(1);

    // Three lumps leave one part of the walkway free. There is time to get there.
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { sim: quick } = facing(6, seed);
      let globs: readonly Glob[] = [];
      let noticed = Infinity;
      run(quick, 0.5 + POISON.warning + POISON.travel + 0.4, (t) => {
        if (globs.length === 0 && quick.globs.length > 0) [globs, noticed] = [[...quick.globs], t];
        const safe = (x: number) => globs.every((g) => Math.abs(g.x - x) > POISON.width / 2 + 0.05);
        // A third of a second to see it.
        if (t < noticed + 0.33) return;
        const { x } = quick.player;
        const places = Array.from({ length: 121 }, (_, i) => -PLAYER.halfWidth + (i / 120) * 2 * PLAYER.halfWidth).filter(safe);
        const to = places.reduce((best, p) => (Math.abs(p - x) < Math.abs(best - x) ? p : best), places[0]!);
        quick.moveDirection = safe(x) ? 0 : Math.sign(to - x);
      });
      expect(quick.strikes, `seed ${seed}`).toBe(0);
    }
  });

  it('does not throw what a body held that you shot', () => {
    const { sim } = facing(6);
    run(sim, 0.7);
    expect(sim.globs).toHaveLength(3);
    const held = sim.targets().find(({ word }) => sim.globs.some((g) => g.head === word.head))!;
    type(sim, held.word.text);
    expect(sim.globs).toHaveLength(2);
    expect(sim.globs.some((g) => g.head === held.word.head)).toBe(false);
  });
});

describe('The Hive at the barricade', () => {
  it('rears up, bursts through, and nothing can save you any more', () => {
    const { sim, hive } = facing(1.9);
    hive.attackIn = 99;
    const events = run(sim, 12);
    const [rears, breached] = [all(events, 'rears'), all(events, 'breached')];
    expect([rears.length, breached.length]).toEqual([1, 1]);
    expect(sim.death).toMatchObject({ cause: 'breach', zombieId: hive.id });
    expect(sim.strikes).toBe(STRIKES.max);
    // It leaps, and lies on top of you.
    for (let t = 0; t < BREACH.lands + 1; t += STEP) sim.update(STEP);
    expect(hive.doing.name).toBe('drowning');
    expect(hive.distance).toBeLessThan(-0.5);
  });

  it('is held up by a finished word even while your gun is being reloaded', () => {
    const { sim, hive } = facing(1.9);
    hive.attackIn = 99;
    while (hive.doing.name !== 'breaching') sim.update(STEP);
    run(sim, BREACH.flinch * 2);
    sim.guns.rounds[sim.guns.kind] = 0;
    sim.guns.reloading = 0;
    const before = hive.doing.name === 'breaching' ? hive.doing.time : NaN;
    type(sim, sim.targets()[0]!.word.text);
    expect(hive.doing).toEqual({ name: 'breaching', time: before - BREACH.flinch });
    // The head is still there: nobody has shot it yet.
    expect(hive.words).toHaveLength(10);
  });

  it('is held up by every head it loses, and dies if you are quick', () => {
    const { sim, hive } = facing(1.9);
    hive.attackIn = 99;
    while (hive.doing.name !== 'breaching') sim.update(STEP);
    const reared = sim.time;
    while (hive.words.length > 0 && !sim.dead) {
      run(sim, 0.8);
      // Everything is typed: only the gun has to catch up.
      const [next] = sim.targets();
      if (next && !sim.dead) type(sim, next.word.text);
    }
    expect(sim.dead).toBe(false);
    expect(sim.time - reared).toBeGreaterThan(BREACH.rears * 2);
    expect(sim.kills).toBe(1);
  });

  it('beats a slow typist, and not a good one', () => {
    const won = (wpm: number) => [1, 2, 3, 4, 5, 6, 7, 8].filter((seed) => {
      const { sim } = facing(24, seed);
      const bot = new Bot(sim, seeded(seed * 31), { wpm });
      for (let t = 0; t < 150 && !sim.dead && sim.zombies.length > 0; t += STEP) (bot.play(), sim.update(STEP));
      return !sim.dead;
    }).length;
    expect(won(20)).toBe(0);
    expect(won(55)).toBeGreaterThanOrEqual(7);
  });
});

describe('a crowd at the barricade', () => {
  it('never leaves you alone, and nobody within reach waits for ever', () => {
    for (const seed of [7, 9]) {
      const sim = new Simulation(seeded(seed * 7919 + 18));
      sim.damageOff = true;
      sim.skipTo(6);
      const bot = new Bot(sim, seeded(seed * 31 + 18), { wpm: 18 });
      const waits = new Map<number, number>();
      let [alone, longest, slowest] = [0, 0, 0];
      let struck = 0;
      run(sim, 170, () => {
        bot.play();
        const near = sim.zombies.filter((z) => z.kind !== 'hive' && z.distance < 1.4 && Math.abs(z.x - sim.player.x) < SWIPE.reach + SWIPE.stretch && Math.abs(z.speed) < 0.3 && z.doing.name !== 'entering');
        const strikes = sim.zombies.some((z) => z.doing.name === 'striking');
        alone = near.length > 0 && !strikes ? alone + STEP : 0;
        longest = Math.max(longest, alone);
        if (strikes) struck += STEP;
        for (const z of near) {
          const waited = z.doing.name === 'striking' ? 0 : (waits.get(z.id) ?? 0) + STEP;
          waits.set(z.id, waited);
          slowest = Math.max(slowest, waited);
        }
      });
      expect(struck).toBeGreaterThan(20);
      expect(longest).toBeLessThan(3);
      expect(slowest).toBeLessThan(14);
    }
  });

  it('strikes over the shoulders of those in front', () => {
    const sim = new Simulation(seeded(2));
    sim.spawningOff = sim.damageOff = true;
    sim.zombies = [0, 1].map((i) => makeZombie({ id: 1 + i, kind: 'armoured', word: i ? 'cat' : 'dog', x: 0, distance: 0.7 + i * 0.95, attackIn: 99 }));
    const hands = new Set(all(run(sim, 20), 'raised').map((e) => e.zombieId));
    expect(hands).toEqual(new Set([1, 2]));
  });
});

describe('marks on the floor', () => {
  it('become one where they touch, so none sends you into the next', () => {
    expect(joined([{ low: 1, high: 2 }, { low: -3, high: -1.5 }, { low: -1.45, high: 0 }])).toEqual([{ low: -3, high: 0 }, { low: 1, high: 2 }]);
    expect(joined([{ low: 0, high: 3 }, { low: 1, high: 2 }])).toEqual([{ low: 0, high: 3 }]);
    expect(joined([])).toEqual([]);
  });
  it('point to the nearest way out that there is', () => {
    expect(escape({ low: -1, high: 1 }, 0.4)).toBe(1);
    expect(escape({ low: -1, high: 1 }, -0.4)).toBe(-1);
    expect(escape({ low: -1, high: 1 }, 1.2)).toBe(0);
    // On one side there is a wall.
    expect(escape({ low: -PLAYER.halfWidth - 0.5, high: 0 }, -PLAYER.halfWidth)).toBe(1);
    expect(escape({ low: -9, high: 9 }, 0)).toBe(0);
  });
});

describe('the barricade', () => {
  /** Boards side by side, a nail on one of them, and a bin that is not a part of it. */
  function build() {
    const box = (w: number, h: number, d: number, x: number, y: number, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const boards = [-3, -2, -1, 0, 1, 2, 3].map((x) => box(0.9, 1, 0.1, x, 0.6));
    const mesh = new THREE.Mesh(mergeGeometries([...boards, box(0.05, 0.05, 0.05, 0, 1.12), box(0.6, 0.9, 0.6, 0, 0.5, 4)]), new THREE.MeshBasicMaterial());
    mesh.name = 'things__wood';
    const station = new THREE.Group().add(mesh);
    station.updateMatrixWorld(true);
    return { mesh, barricade: new Barricade(station, seeded(4)) };
  }
  const middles = (barricade: Barricade) => barricade.group.children.filter((c) => c.visible).map((c) => new THREE.Vector3().setFromMatrixPosition(c.matrix));

  it('is made of its big pieces, with the small ones on them, and stays whole until something happens', () => {
    const { mesh, barricade } = build();
    expect(barricade.count).toBe(7);
    expect(middles(barricade)).toHaveLength(0);
    expect(mesh.geometry.index!.count).toBe(9 * 36);
  });

  it('bursts where The Hive comes through, falls towards you and comes to rest', () => {
    const { mesh, barricade } = build();
    barricade.smash(0, 0);
    // The four boards at the ends stay. So does the bin.
    expect(middles(barricade)).toHaveLength(3);
    expect(mesh.geometry.index!.count).toBe(5 * 36);
    for (let t = 0; t < 6; t += STEP) barricade.update(STEP);
    // Every piece carries all the points of its mesh, so only its own corners count.
    const lies = () => barricade.group.children.filter((c) => c.visible).map((c) => {
      const part = c.children[0] as THREE.Mesh;
      const { index } = part.geometry;
      const all = part.geometry.getAttribute('position');
      const middle = new THREE.Vector3();
      for (let i = 0; i < index!.count; i++) middle.add(new THREE.Vector3().fromBufferAttribute(all, index!.getX(i)));
      return middle.divideScalar(index!.count).applyMatrix4(c.matrix);
    });
    const after = lies();
    for (const { x, y, z } of after) {
      expect(z).toBeGreaterThan(0.4);
      expect(z).toBeLessThan(6);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(PLAYER.walkwayHeight + 0.8);
      expect(Math.abs(x)).toBeLessThan(6);
    }
    for (let t = 0; t < 1; t += STEP) barricade.update(STEP);
    lies().forEach((p, i) => expect(p.distanceTo(after[i]!)).toBeLessThan(0.02));
  });

  it('rattles under its hands, and is as good as new for the next run', () => {
    const { mesh, barricade } = build();
    barricade.rattle(0, 0.8, 1.3);
    expect(middles(barricade).length).toBeGreaterThan(0);
    barricade.rattle(0, 0, 1.4);
    expect(middles(barricade)).toHaveLength(0);
    expect(mesh.geometry.index!.count).toBe(9 * 36);
    barricade.smash(1, 0);
    barricade.restore();
    expect(middles(barricade)).toHaveLength(0);
    expect(mesh.geometry.index!.count).toBe(9 * 36);
  });
});

describe('drowning in poison', () => {
  const start = { x: 0.4, y: PLAYER.walkwayHeight + PLAYER.eyeHeight, z: PLAYER.standBack, pitch: -0.04, yaw: 0.1, roll: 0 };

  it('is one smooth fall, three gushes of vomit, and then the dark', () => {
    const dying = new Dying('breach', { ...start }, 1, 0.2);
    let before = { ...dying.eyes };
    const seen: { at: number; what: Moment }[] = [];
    for (let t = 0; t < DEATH.lasts; t += STEP) {
      seen.push(...dying.update(STEP).map((what) => ({ at: dying.time, what })));
      const { eyes } = dying;
      expect(Math.hypot(eyes.x - before.x, eyes.y - before.y, eyes.z - before.z) / STEP).toBeLessThan(14);
      expect(eyes.y).toBeGreaterThan(0.12);
      before = { ...eyes };
    }
    const at = (what: Moment) => seen.filter((s) => s.what === what).map((s) => s.at);
    expect(at('floor')).toHaveLength(1);
    expect(at('floor')[0]).toBeCloseTo(BREACH.floor, 1);
    expect(at('vomit')).toHaveLength(3);
    expect(at('vomit')[0]).toBeGreaterThan(at('floor')[0]!);
    expect(at('drowned')[0]).toBeGreaterThan(at('vomit')[2]!);
    // The mouths open exactly when it comes.
    for (const t of at('vomit')) expect(heave(t + 0.3)).toBeGreaterThan(0.8);
    expect(heave(BREACH.vomits - 0.1)).toBe(0);
    expect(heave(BREACH.vomits + 4 * BREACH.heaves)).toBe(0);
    // Never two lights within a third of a second.
    const lights = seen.filter((s) => ['flicker', 'train', 'steady', 'torch', 'red'].includes(s.what)).map((s) => s.at);
    expect(lights).toHaveLength(5);
    // The torch is your own and only goes out once.
    const lamps = seen.filter((s) => ['flicker', 'train', 'steady', 'red'].includes(s.what)).map((s) => s.at);
    lamps.slice(1).forEach((t, i) => expect(t - lamps[i]!).toBeGreaterThan(0.33));
    expect(dying.dark).toBe(1);
  });
});
