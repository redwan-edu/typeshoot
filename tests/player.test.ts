import { describe, expect, it } from 'vitest';
import { tidy } from '../src/config/settings';
import { CAMERA, GUN, SCORE, floorAt } from '../src/config/tuning';
import { Simulation, makeZombie } from '../src/core/simulation';
import { CameraMotion } from '../src/player/cameraMotion';
import { Footsteps } from '../src/player/footsteps';
import { AimTurn, Follow, Kick, Spring } from '../src/player/motion';
import { Score } from '../src/score/score';
import { spreadWords, wordSize, type WordBox } from '../src/ui/wordLayout';

describe('gun movement', () => {
  it('peaks at the requested size and settles without wobbling', () => {
    const kick = new Kick(26);
    kick.hit(1);
    const path = Array.from({ length: 120 }, () => kick.update(1 / 120));
    expect(Math.max(...path)).toBeCloseTo(1, 1);
    expect(Math.min(...path)).toBeGreaterThanOrEqual(0);
    expect(path.at(-1)!).toBeLessThan(0.001);
  });

  it.each([30, 60, 144])('stays smooth firing 12 times a second at %i frames a second', (fps) => {
    const kick = new Kick(26);
    let highest = 0;
    let lowest = Infinity;
    let jump = 0;
    let before = 0;
    let next = 0;
    for (let frame = 0; frame < fps * 5; frame++) {
      if (frame / fps >= next) {
        kick.hit(1);
        next += 1 / 12;
      }
      const value = kick.update(1 / fps);
      jump = Math.max(jump, Math.abs(value - before) * fps);
      before = value;
      highest = Math.max(highest, value);
      if (frame > fps) lowest = Math.min(lowest, value);
    }
    expect(highest).toBeLessThan(1.35);
    expect(lowest).toBeGreaterThanOrEqual(0);
    // Never moves faster than a single shot's own starting speed.
    expect(jump).toBeLessThan(26 * Math.E * 1.05);
  });

  it('reaches a new target within 0.12 seconds at any frame rate', () => {
    for (const fps of [30, 60, 144]) {
      const aim = new AimTurn(GUN.aimTime);
      aim.begin();
      for (let t = 0; t < 0.12 - 1e-9; t += 1 / fps) aim.update(0.5, -0.2, 1 / fps);
      expect(aim.yaw).toBeCloseTo(0.5, 6);
      expect(aim.pitch).toBeCloseTo(-0.2, 6);
    }
  });

  it('follows without overshooting', () => {
    const follow = new Follow(0.3);
    const path = Array.from({ length: 240 }, () => follow.update(1, 1 / 60));
    expect(Math.max(...path)).toBeLessThanOrEqual(1);
    expect(path.at(-1)!).toBeCloseTo(1, 3);
  });
});

describe('camera', () => {
  /** Watches the view for a while and returns the widest turn, bob and fastest turn. */
  function watch(strikes: number, calm: boolean, target: { yaw: number; pitch: number } | null, seconds = 60) {
    const motion = new CameraMotion();
    const seen = { yaw: 0, pitch: 0, lift: 0, turnSpeed: 0 };
    let before = 0;
    for (let i = 0; i < seconds * 60; i++) {
      motion.update({ target, strikes, velocity: 0, calm }, 1 / 60);
      seen.yaw = Math.max(seen.yaw, Math.abs(motion.yaw));
      seen.pitch = Math.max(seen.pitch, Math.abs(motion.pitch));
      seen.lift = Math.max(seen.lift, Math.abs(motion.lift));
      seen.turnSpeed = Math.max(seen.turnSpeed, Math.abs(motion.yaw - before) * 60);
      before = motion.yaw;
    }
    return seen;
  }

  it('moves very little while idle', () => {
    const idle = watch(0, false, null, 300);
    expect(idle.yaw).toBe(0);
    expect(idle.pitch).toBeLessThan(0.0035); // a fifth of a degree
    expect(idle.lift).toBeLessThan(0.01); // one centimetre
  });

  it('breathes harder with each strike', () => {
    const lifts = [0, 1, 2, 3, 4].map((strikes) => watch(strikes, false, null).lift);
    for (let i = 1; i < 5; i++) expect(lifts[i]).toBeGreaterThan(lifts[i - 1]! * 1.1);
    expect(lifts[4]).toBeGreaterThan(lifts[0]! * 2);
    expect(lifts[4]).toBeLessThan(0.035);
  });

  it('glances at the target gently and never far', () => {
    const seen = watch(0, false, { yaw: 1.4, pitch: -0.8 });
    expect(seen.yaw).toBeCloseTo(CAMERA.lookYaw, 3);
    expect(seen.pitch).toBeLessThan(CAMERA.lookPitch + 0.005);
    expect(seen.turnSpeed).toBeLessThan(0.3);
  });

  it('stays nearly still with less camera movement on', () => {
    const calm = watch(2, true, { yaw: 1, pitch: 0.3 });
    expect(calm.yaw).toBe(0);
    expect(calm.lift).toBeLessThan(0.007);
  });
});

describe('score', () => {
  it('matches the example in the PRD', () => {
    const score = new Score();
    score.streak = 25;
    score.word('grave'.length);
    score.kill('walker');
    // (50 for the word + 50 for the Walker) x 2, on top of its letters.
    expect(score.points).toBe(200);
    for (let i = 0; i < 5; i++) score.letter();
    expect(score.points).toBe(300);
  });

  it('raises the combo at 20, 50, 100 and 150 letters', () => {
    const score = new Score();
    const levels: number[] = [];
    for (let i = 1; i <= 160; i++) {
      score.letter();
      if (score.combo !== levels.length) levels.push(i);
    }
    expect(levels).toEqual([1, 20, 50, 100, 150]);
    expect(score.comboProgress).toBe(1);
  });

  it('resets the combo, but not the points, on a typo', () => {
    const sim = new Simulation(() => 0.5);
    sim.zombies = [makeZombie({ id: 9, kind: 'spitter', word: 'dark', distance: 10, attackIn: 99 })];
    for (const letter of 'dar') sim.typeLetter(letter);
    sim.typeLetter('x');
    expect(sim.score.streak).toBe(0);
    expect(sim.score.bestStreak).toBe(3);
    expect(sim.score.points).toBe(3 * SCORE.letter);
    sim.typeLetter('k');
    expect(sim.score.points).toBe(4 * SCORE.letter + 4 * SCORE.wordPerLetter + SCORE.kill.spitter);
  });
});

describe('forehead words', () => {
  const overlap = (a: WordBox, b: WordBox) =>
    Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2;

  it('keeps ten crowded words apart and inside every supported window', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440]] as const) {
      for (const textSize of [1, 1.25, 1.5]) {
        for (let round = 0; round < 40; round++) {
          const boxes = Array.from({ length: 10 }, () => {
            const size = wordSize(3 + random() * 28, height, textSize);
            return { x: width * (0.35 + random() * 0.3), y: height * (0.4 + random() * 0.15), width: size * (3 + random() * 7), height: size * 1.45 };
          });
          const first = { ...boxes[0]! };
          spreadWords(boxes, width, height);
          expect(boxes[0]).toEqual(first);
          const bad = boxes.some(
            (a, i) =>
              boxes.slice(i + 1).some((b) => overlap(a, b)) ||
              a.x - a.width / 2 < 0 || a.x + a.width / 2 > width || a.y - a.height / 2 < 0 || a.y + a.height / 2 > height,
          );
          expect(bad).toBe(false);
        }
      }
    }
  });

  it('never shrinks below a readable size', () => {
    expect(wordSize(31.5, 720, 1)).toBeGreaterThanOrEqual(16);
    expect(wordSize(31.5, 1440, 1)).toBeGreaterThanOrEqual(28);
    expect(wordSize(31.5, 1080, 1.5)).toBeGreaterThan(wordSize(31.5, 1080, 1));
  });
});

describe('settings', () => {
  it('repairs missing or damaged saves', () => {
    const normal = { difficulty: 'normal', fov: 70, textSize: 1, easyFont: false, calmCamera: false, quality: 'auto', volume: 0.8, music: 0.5, ambience: 0.6, lessFlashing: false, gore: 'full', fullScreen: true };
    for (const saved of [null, 'x', 5, {}, { fov: 'wide', textSize: 9, easyFont: 1, quality: 'ultra' }, { fov: NaN }]) {
      expect(tidy(saved)).toEqual(normal);
    }
    expect(tidy({ fov: 400 }).fov).toBe(90);
    expect(tidy({ fov: 10 }).fov).toBe(60);
    expect(tidy({ difficulty: 'hard' }).difficulty).toBe('hard');
    expect(tidy({ difficulty: 'impossible' }).difficulty).toBe('normal');
    expect(tidy({ calmCamera: false }, true).calmCamera).toBe(false);
    expect(tidy({}, true).calmCamera).toBe(true);
    expect(tidy({ fullScreen: false }).fullScreen).toBe(false);
  });
});

describe('steps', () => {
  /** Walks for a while at a steady speed, then stands still for a second. */
  function walk(speed: number, seconds: number) {
    const steps = new Footsteps();
    const landings: number[] = [];
    let time = 0;
    let lowest = 0;
    let highest = 0;
    steps.onStep = () => landings.push(time);
    for (; time < seconds + 1; time += 1 / 120) {
      steps.update(time < seconds ? speed : 0, 1 / 120);
      lowest = Math.min(lowest, steps.lift);
      highest = Math.max(highest, steps.lift);
    }
    return { landings, lowest, highest, end: steps.lift };
  }

  it('puts a foot down at a steady beat, faster when moving faster', () => {
    const run = walk(4, 1.5).landings;
    const stroll = walk(1, 3).landings;
    const beat = (l: number[]) => (l.at(-2)! - l[0]!) / (l.length - 2);
    expect(beat(run)).toBeCloseTo(0.25, 1);
    expect(beat(stroll)).toBeGreaterThan(beat(run) * 1.5);
  });

  it('bobs with every step, by a few centimetres at most, and comes to rest', () => {
    const { lowest, highest, end } = walk(4, 1.5);
    expect(highest - lowest).toBeGreaterThan(0.015);
    expect(highest - lowest).toBeLessThan(0.08);
    expect(Math.abs(end)).toBeLessThan(0.001);
  });

  it('makes no step while standing still', () => {
    expect(walk(0, 2).landings).toHaveLength(0);
  });

  it('knows water from metal along the whole walkway', () => {
    const floors = Array.from({ length: 61 }, (_, i) => floorAt(-3 + i / 10));
    expect(new Set(floors)).toEqual(new Set(['metal', 'water']));
  });

  it('leans into the movement, then settles', () => {
    const motion = new CameraMotion();
    const go = (velocity: number, seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) motion.update({ target: null, strikes: 0, velocity, calm: false }, 1 / 60);
      return motion.roll;
    };
    // Tilting right is a negative turn around the line of sight.
    expect(go(4, 0.6)).toBeLessThan(-0.02);
    expect(Math.abs(go(0, 3))).toBeLessThan(0.002);
  });
});

describe('spring', () => {
  it.each([[1 / 30], [1 / 144]])('swings a little too far and settles, whatever the frame rate (%f s)', (dt) => {
    const spring = new Spring(2.1, 0.5);
    const path: number[] = [];
    for (let t = 0; t < 3; t += dt) path.push(spring.update(1, dt));
    expect(Math.max(...path)).toBeGreaterThan(1.05);
    expect(Math.max(...path)).toBeLessThan(1.25);
    expect(path.at(-1)).toBeCloseTo(1, 3);
  });
});
