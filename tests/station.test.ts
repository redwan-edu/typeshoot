import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANES, PILLARS } from '../src/config/tuning';
import { QUALITY, QUALITY_LEVELS, QualityPilot, type Choice, type Quality } from '../src/config/quality';
import { LightShow } from '../src/world/lightShow';
import { SURFACES } from '../src/world/materials';

const ASSETS = 'public/assets';
const info = JSON.parse(readFileSync(`${ASSETS}/station/station.json`, 'utf8'));

function glbJson(): { meshes: unknown[]; materials: { name: string }[] } {
  const file = readFileSync(`${ASSETS}/station/station.glb`);
  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8'));
}

function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(join(folder, e.name)) : [join(folder, e.name)]));
}

describe('station files', () => {
  it('has its pillars exactly where the game rules expect them', () => {
    expect(info.pillars).toEqual(PILLARS.map(({ x, distance }) => ({ x, distance })));
  });

  it('has a known look for every surface in the model', () => {
    for (const { name } of glbJson().materials) {
      if (name === 'glass' || name.startsWith('tube_')) continue;
      expect(SURFACES, name).toHaveProperty(name);
    }
  });

  it('has every texture its surfaces use, and credits every downloaded one', () => {
    const files = new Set(readdirSync(`${ASSETS}/textures`));
    const credits = readFileSync('CREDITS.md', 'utf8');
    for (const { texture, picture } of Object.values(SURFACES)) {
      if (picture) expect(files).toContain(`${picture}.webp`);
      if (!texture) continue;
      for (const map of ['diff', 'nor', 'arm']) expect(files).toContain(`${texture}_${map}.webp`);
      expect(credits).toContain(texture.replace(/_rust$/, ''));
    }
  });

  it('stays well inside 80 MB with everything in it, also what is loaded later on', () => {
    const size = filesIn('public').reduce((sum, f) => sum + statSync(f).size, 0);
    expect(size / 1e6).toBeLessThan(70);
  });

  it('keeps zombie lanes clear of the train and the right wall', () => {
    expect(Math.min(...LANES)).toBeGreaterThanOrEqual(-4);
    expect(Math.max(...LANES)).toBeLessThanOrEqual(4);
  });
});

describe('light show', () => {
  const STEP = 1 / 60;

  it('keeps every light in range and never flashes more than 3 times in a second', () => {
    let seed = 5;
    const show = new LightShow(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const events = new Set<string>();
    const rises: Record<string, number[]> = { steady: [], flicker: [], train: [], red: [] };
    const low: Record<string, boolean> = {};
    let darkest = 1;
    let brightest = 0;
    for (let t = 0; t < 1200; t += STEP) {
      const event = show.update(STEP);
      if (event) events.add(event);
      for (const [name, level] of Object.entries(show.levels)) {
        darkest = Math.min(darkest, level);
        brightest = Math.max(brightest, level);
        if (level < 0.5) low[name] = true;
        else if (level > 0.75 && low[name]) {
          low[name] = false;
          rises[name]!.push(t);
        }
      }
    }
    expect(darkest).toBeGreaterThanOrEqual(0);
    expect(brightest).toBeLessThanOrEqual(1.05);
    expect(events).toEqual(new Set(['sparks', 'rumble', 'blackout']));
    expect(rises.flicker!.length).toBeGreaterThan(50);
    for (const [name, times] of Object.entries(rises)) {
      times.forEach((t, i) => i >= 3 && expect(t - times[i - 3]!, name).toBeGreaterThan(1));
    }
  });
});

describe('quality', () => {
  it('asks for more at each level', () => {
    const [low, medium, high] = QUALITY_LEVELS.map((q) => QUALITY[q]);
    expect(low!.lampShadows).toBe(0);
    expect(low!.reflection).toBe(0);
    expect(medium!.reflection).toBeGreaterThan(0);
    expect(high!.lampShadows).toBeGreaterThan(medium!.lampShadows);
    expect(high!.lightBeams).toBe(true);
  });

  describe('graphics that suit the computer', () => {
    /** Draws `seconds` of pictures. Returns every change that was made. */
    const run = (pilot: QualityPilot, from: Choice, seconds: number, { frame, card, calm = true }: { frame: number; card: number | null; calm?: boolean }) => {
      const changes: Choice[] = [];
      let now = from;
      for (let t = 0; t < seconds; t += frame) {
        const next = pilot.check(now, { seconds: frame, card, calm });
        // Wide awake, it is twice as fast.
        if (next === 'wake') pilot.woken(now.quality, card! / 2);
        else if (next) changes.push((now = next));
      }
      return changes;
    };
    const at = (quality: Quality, sharpness = 1): Choice => ({ quality, sharpness });

    it('goes up while nobody plays, as long as the graphics card has time to spare', () => {
      expect(run(new QualityPilot(), at('low'), 30, { frame: 1 / 60, card: 4 })).toEqual([at('medium'), at('high')]);
      expect(run(new QualityPilot(), at('medium'), 30, { frame: 1 / 60, card: 12 })).toEqual([]);
      // Never in the middle of a run, and never without knowing what it costs.
      expect(run(new QualityPilot(), at('low'), 60, { frame: 1 / 60, card: 1, calm: false })).toEqual([]);
      expect(run(new QualityPilot(), at('low'), 60, { frame: 1 / 60, card: null })).toEqual([]);
    });

    it('draws fewer pixels first when pictures come too slowly, and then goes down a level', () => {
      expect(run(new QualityPilot(), at('medium'), 11, { frame: 1 / 30, card: 30, calm: false })).toEqual([at('medium', 0.86), at('medium', 0.74), at('low')]);
      // Fewer pixels are of no use if it is the processor that is too slow.
      expect(run(new QualityPilot(), at('medium'), 5, { frame: 1 / 30, card: 5, calm: false })).toEqual([at('low')]);
      expect(run(new QualityPilot(), at('low', 0.74), 30, { frame: 1 / 20, card: 48 })).toEqual([]);
    });

    it('ignores pauses and short hiccups', () => {
      const pilot = new QualityPilot();
      expect(pilot.check(at('medium'), { seconds: 5, card: 5, calm: false })).toBeNull();
      for (let i = 0; i < 10; i++) {
        expect(run(pilot, at('medium'), 1, { frame: 1 / 25, card: 30, calm: false })).toEqual([]);
        expect(run(pilot, at('medium'), 3, { frame: 1 / 60, card: 8, calm: false })).toEqual([]);
      }
    });

    it('does not jump back and forth: what was too slow has to wait, longer every time', () => {
      const pilot = new QualityPilot();
      const waits: number[] = [];
      for (let i = 0; i < 3; i++) {
        expect(run(pilot, at('medium'), 5, { frame: 1 / 30, card: 5, calm: false })).toEqual([at('low')]);
        let waited = 0;
        while (run(pilot, at('low'), 1, { frame: 1 / 60, card: 1 }).length === 0) waited++;
        waits.push(waited);
      }
      expect(waits[0]).toBeGreaterThan(50);
      expect(waits[1]).toBeGreaterThan(waits[0]! * 1.7);
      expect(waits[2]).toBeGreaterThan(waits[1]! * 1.7);
    });

    it('remembers what was too much for this computer', () => {
      expect(run(new QualityPilot('high'), at('low'), 60, { frame: 1 / 60, card: 1 })).toEqual([at('medium')]);
    });

    it('sharpens the picture again once there is time for it', () => {
      const pilot = new QualityPilot();
      expect(run(pilot, at('medium'), 3.2, { frame: 1 / 40, card: 24, calm: false })).toEqual([at('medium', 0.86)]);
      expect(run(pilot, at('medium', 0.86), 200, { frame: 1 / 60, card: 7, calm: false })).toEqual([at('medium')]);
    });
  });
});
