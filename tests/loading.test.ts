import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHEET, SIZES, placeOf, toByte, toLight } from '../src/world/reflections';

describe('the first page', () => {
  const page = readFileSync('index.html', 'utf8');
  const early = [...page.matchAll(/rel="preload"[^>]*href="([^"]+)"/g)].map(([, href]) => href!);

  it('asks early only for files that exist, and for none twice', () => {
    expect(early.length).toBeGreaterThan(8);
    for (const href of early) expect(existsSync(`public${href}`), href).toBe(true);
    expect(new Set(early).size).toBe(early.length);
  });

  it('leaves everything that can wait for later', () => {
    expect(early.filter((href) => /weapon|score|hive|conductor/.test(href))).toEqual([]);
  });

  it('names every file the way the game does', () => {
    const code = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(`src/${f}`, 'utf8')).join('\n');
    // The game puts some names together. The last part is always written out somewhere.
    for (const href of early.filter((one) => one.startsWith('/assets/'))) {
      const name = href.split('/').pop()!.replace(/(_(diff|nor|arm|colour|normal|surface))?\.\w+$/, '');
      expect(code, href).toContain(name);
    }
  });
});

describe('the photograph of the station', () => {
  it('keeps dark corners and bright lamps apart', () => {
    for (const light of [0.01, 0.05, 0.3, 1, 8, 60, 160]) expect(Math.abs(toLight(toByte(light)) / light - 1)).toBeLessThan(light < 0.05 ? 0.25 : 0.06);
    expect(toLight(toByte(0))).toBe(0);
    expect(toByte(1e6)).toBe(255);
    for (let byte = 0; byte < 256; byte++) expect(toByte(toLight(byte))).toBe(byte);
  });

  it('has room for all six sides and their smaller versions, and none covers another', () => {
    const taken = new Uint8Array(SHEET.width * SHEET.height);
    for (let side = 0; side < 6; side++) {
      SIZES.forEach((size, version) => {
        const { x, y } = placeOf(side, version);
        expect(x + size).toBeLessThanOrEqual(SHEET.width);
        expect(y + size).toBeLessThanOrEqual(SHEET.height);
        for (let row = y; row < y + size; row++) for (let col = x; col < x + size; col++) taken[row * SHEET.width + col]!++;
      });
    }
    expect(taken.some((times) => times > 1)).toBe(false);
  });
});
