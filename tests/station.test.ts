import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LANES, PILLARS } from '../src/config/tuning';
import { QUALITY, QUALITY_LEVELS, QualityGuard } from '../src/config/quality';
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

  it('stays inside the 80 MB first download, with room left for sound', () => {
    const size = filesIn('public').reduce((sum, f) => sum + statSync(f).size, 0);
    expect(size / 1e6).toBeLessThan(65);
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

  it('steps down only after lasting slowness, and never below low', () => {
    const guard = new QualityGuard();
    const feed = (seconds: number, frame: number, level: 'low' | 'medium' = 'medium') => {
      for (let t = 0; t < seconds; t += frame) {
        const next = guard.check(level, frame);
        if (next) return next;
      }
      return null;
    };
    expect(feed(60, 1 / 60)).toBeNull();
    expect(feed(2, 1 / 20)).toBeNull();
    expect(feed(3, 1 / 60)).toBeNull();
    expect(guard.check('medium', 5)).toBeNull();
    expect(feed(10, 1 / 20)).toBe('low');
    expect(feed(10, 1 / 20, 'low')).toBeNull();
  });
});
