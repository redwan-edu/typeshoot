import { describe, expect, it } from 'vitest';
import { bringUpToDate, tidy } from '../src/config/settings';
import { MASTERS, PLATFORM, SPAWN } from '../src/config/tuning';
import { Arrivals } from '../src/core/arrivals';
import { makeZombie, type Zombie } from '../src/core/simulation';
import { letters, passing } from '../src/ui/flaps';
import { step } from '../src/ui/menuKeys';
import { ARRIVES, Ride, lightAt, shineOn } from '../src/ui/ride';
import { LightShow } from '../src/world/lightShow';
import { TitleShow } from '../src/world/titleShow';

describe('arrow keys in the menus', () => {
  const rows = [1, 3, 2, 1];
  it('go up and down between rows, and around at both ends', () => {
    expect(step(rows, [0, 0], 'ArrowDown')).toEqual([1, 0]);
    expect(step(rows, [3, 0], 'ArrowDown')).toEqual([0, 0]);
    expect(step(rows, [0, 0], 'ArrowUp')).toEqual([3, 0]);
  });
  it('go left and right within a row, and never past the end of a shorter one', () => {
    expect(step(rows, [1, 2], 'ArrowRight')).toEqual([1, 0]);
    expect(step(rows, [1, 0], 'ArrowLeft')).toEqual([1, 2]);
    expect(step(rows, [1, 2], 'ArrowDown')).toEqual([2, 1]);
  });
});

describe('the departure board', () => {
  it('shows another letter with every flip and stops at the right one', () => {
    for (let start = 0; start < 36; start++) {
      let before = '';
      for (let left = 12; left > 0; left--) {
        const now = passing('R', left, start);
        expect(now).toMatch(/^[A-Z0-9]$/);
        expect(now).not.toBe(before);
        before = now;
      }
      expect(passing('R', 0, start)).toBe('R');
    }
  });
});

describe('the columns of the board', () => {
  it('never cut a number, and keep names in line', () => {
    expect(letters('1,234,567', 8, true).join('')).toBe('1,234,567');
    expect(letters('12', 4, true).join('')).toBe('  12');
    expect(letters('Mira', 6, false).join('')).toBe('MIRA  ');
  });
});

describe('the loading tunnel', () => {
  it('has a light that only ever comes closer', () => {
    for (let done = 0.05; done <= 1; done += 0.05) expect(lightAt(done)).toBeLessThan(lightAt(done - 0.05));
    expect(lightAt(2)).toBe(lightAt(1));
    expect(lightAt(-1)).toBe(lightAt(0));
  });
  it('lights what is in front of the train, and not what is behind it', () => {
    expect(shineOn(30, 20)).toBe(0);
    expect(shineOn(19, 20)).toBeGreaterThan(shineOn(5, 20));
  });
  it('rides on at the same pace, however unevenly loading goes', () => {
    const [stuck, quick] = [new Ride(), new Ride()];
    for (let i = 0; i < 300; i++) {
      quick.progress(i / 300);
      for (const ride of [stuck, quick]) ride.update(1 / 60);
    }
    expect(stuck.travelled).toBeCloseTo(quick.travelled);
    expect(stuck.travelled).toBeGreaterThan(15);
    // For those who don't like movement it goes much slower.
    const calm = new Ride(true);
    for (let i = 0; i < 300; i++) calm.update(1 / 60);
    expect(calm.travelled).toBeLessThan(stuck.travelled / 4);
  });
  it('has a line that never jumps, never goes back and is only full at the end', () => {
    const ride = new Ride();
    let before = 0;
    const step = (most: number) => {
      ride.update(1 / 60);
      expect(ride.filled).toBeGreaterThan(before);
      expect(ride.filled - before).toBeLessThan(most);
      before = ride.filled;
    };
    for (const done of [0.1, 0.6, 0.5, 0.61]) {
      ride.progress(done);
      for (let i = 0; i < 90; i++) step(0.03);
    }
    expect(ride.filled).toBeGreaterThan(0.58);
    expect(ride.filled).toBeLessThan(0.7);
    expect(ride.arrived).toBe(0);
    ride.arrive();
    for (let t = 0; t < ARRIVES; t += 1 / 60) ride.update(1 / 60);
    expect(ride.arrived).toBeCloseTo(1, 1);
    expect(ride.filled).toBeGreaterThan(0.99);
  });
});

describe('behind the title', () => {
  it('zombies wander about in the fog without a word, and never come close or leave the platform', () => {
    let seed = 7;
    const show = new TitleShow(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const from = show.zombies.map((z) => ({ x: z.x, distance: z.distance }));
    let [near, far, left, right, fast] = [99, 0, 99, -99, 0];
    for (let t = 0; t < 600; t += 1 / 30) {
      show.drift(1 / 30);
      for (const z of show.zombies) {
        [near, far] = [Math.min(near, z.distance), Math.max(far, z.distance)];
        [left, right] = [Math.min(left, z.x), Math.max(right, z.x)];
        fast = Math.max(fast, Math.abs(z.speed));
      }
    }
    expect(near).toBeGreaterThan(7);
    expect(far).toBeLessThan(SPAWN.distance);
    expect(left).toBeGreaterThan(PLATFORM.left);
    expect(right).toBeLessThan(PLATFORM.right);
    expect(fast).toBeLessThan(0.7);
    expect(show.targets()).toEqual([]);
    expect(show.strikes).toBe(0);
    show.zombies.forEach((z, i) => expect(Math.hypot(z.x - from[i]!.x, z.distance - from[i]!.distance)).toBeGreaterThan(0.2));
  });
});

describe('less flashing', () => {
  /** The largest change of any light within a third of a second. */
  const jump = (gentle: boolean) => {
    let seed = 11;
    const show = new LightShow(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    show.gentle = gentle;
    const seen: number[][] = [];
    let most = 0;
    for (let i = 0; i < 60 * 120; i++) {
      show.update(1 / 60);
      if (i % 700 === 300) show.pulse();
      if (i === 4000) show.surge();
      seen.push(Object.values(show.levels));
      const before = seen[Math.max(0, i - 20)]!;
      seen[i]!.forEach((level, group) => (most = Math.max(most, Math.abs(level - before[group]!))));
    }
    return most;
  };
  it('keeps every lamp steady, whatever happens', () => {
    expect(jump(false)).toBeGreaterThan(0.8);
    expect(jump(true)).toBeLessThan(0.7);
    const show = new LightShow(() => 0.3);
    show.gentle = true;
    for (let i = 0; i < 600; i++) show.update(1 / 60);
    let [low, high] = [9, 0];
    for (let i = 0; i < 1800; i++) {
      show.update(1 / 60);
      low = Math.min(low, show.levels.flicker, show.levels.train);
      high = Math.max(high, show.levels.flicker, show.levels.train);
    }
    expect(high - low).toBeLessThan(0.1);
  });
});

describe('new settings', () => {
  it('start with automatic graphics once, and keep what you choose after that', () => {
    expect(bringUpToDate({ quality: 'low', music: 0.2 })).toEqual({ quality: 'auto', music: 0.2 });
    expect(bringUpToDate({ quality: 'low', revision: 2 })).toMatchObject({ quality: 'low' });
    expect(bringUpToDate(null)).toBeNull();
  });

  it('have sensible values for players from before', () => {
    const old = tidy({ difficulty: 'hard', volume: 0.3 }, false);
    expect(old).toMatchObject({ difficulty: 'hard', volume: 0.3, ambience: 0.6, lessFlashing: false });
    expect(tidy({ ambience: 7, lessFlashing: 'yes' }, false)).toMatchObject({ ambience: 1, lessFlashing: false });
  });
});

describe('before a master', () => {
  it('falls silent once, a moment before it steps out', () => {
    const arrivals = new Arrivals(() => 0.5, 'normal', () => true);
    arrivals.begin(3);
    const zombies: Zombie[] = [];
    let [hushedAt, hushes, cameAt] = [NaN, 0, NaN];
    for (let t = 0; t < 200 && Number.isNaN(cameAt); t += 1 / 60) {
      const kind = arrivals.next(1 / 60, zombies);
      if (arrivals.hushed) (hushes++, (hushedAt = t));
      if (!kind) continue;
      if (kind === 'conductor') cameAt = t;
      // Everyone before it dies at once.
      arrivals.arrived(makeZombie({ id: 1, kind }));
    }
    expect(hushes).toBe(1);
    expect(cameAt - hushedAt).toBeCloseTo(MASTERS.hush, 1);
  });
});
