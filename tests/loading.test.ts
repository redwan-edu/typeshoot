import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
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

describe('a page whose style or program is missing', () => {
  // A browser counts every line break as one character, however the file was saved.
  const page = readFileSync('index.html', 'utf8').replaceAll('\r\n', '\n');
  const inside = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map(([, code]) => code!);
  const link = { tagName: 'LINK', href: 'https://game.example/program/index-a1.css' };

  /** Opens the page once. What is stored stays for the next time. */
  function open(stored: Map<string, string> | null = new Map()) {
    const heard = new Map<string, (event: object) => void>();
    const timers: number[] = [];
    const said: string[] = [];
    const root = { style: { cssText: '' }, append: (line: { textContent: string }) => said.push(line.textContent) };
    const location = { reload: vi.fn() };
    const refuse = () => { throw new Error('not allowed'); };
    const storage = stored
      ? { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: unknown) => stored.set(key, String(value)), removeItem: (key: string) => stored.delete(key) }
      : { getItem: refuse, setItem: refuse, removeItem: refuse };
    const names = { addEventListener: (type: string, listen: (event: object) => void) => heard.set(type, listen), document: { documentElement: root, createElement: () => ({ style: {}, setAttribute: () => {} }) }, sessionStorage: storage, location, stop: vi.fn(), setTimeout: (go: () => void, ms: number) => (timers.push(ms / 1000), go()) };
    new Function(...Object.keys(names), inside[0]!)(...Object.values(names));
    return { fail: (target: object = link) => heard.get('error')!({ target }), arrive: () => heard.get('load')!({}), timers, said, root, reload: location.reload };
  }

  it('looks after itself with one script, which browsers are told to accept', () => {
    expect(inside).toHaveLength(1);
    expect(readFileSync('public/_headers', 'utf8')).toContain(`'sha256-${createHash('sha256').update(inside[0]!).digest('base64')}'`);
    // Before anything that can be missing.
    expect(page.indexOf('<script>')).toBeLessThan(page.indexOf('rel="preload"'));
  });

  it('hides itself and loads again, once for all that is missing', () => {
    const one = open();
    one.fail();
    one.fail({ tagName: 'SCRIPT', src: 'https://game.example/program/index-b2.js' });
    expect([one.timers, one.reload.mock.calls.length, one.said]).toEqual([[1], 1, []]);
    expect(one.root.style.cssText).toContain('hidden');
  });

  it('waits longer each time, and in the end says so instead of trying for ever', () => {
    const stored = new Map<string, string>();
    const waits: number[] = [];
    let last = open(stored);
    for (let i = 0; i < 20; i++) {
      last = open(stored);
      last.fail();
      if (last.reload.mock.calls.length === 0) break;
      waits.push(...last.timers);
    }
    expect(waits).toEqual([...waits].sort((a, b) => a - b));
    expect(waits.reduce((a, b) => a + b)).toBeGreaterThanOrEqual(120);
    expect(last.said).toEqual([expect.stringMatching(/reload the page/)]);
    // Whoever does that gets all tries again.
    expect(stored.size).toBe(0);
  });

  it('begins anew once everything has arrived', () => {
    const stored = new Map<string, string>();
    open(stored).fail();
    expect(stored.size).toBe(1);
    open(stored).arrive();
    expect(stored.size).toBe(0);
  });

  it('never loads again when it cannot count, nor because of anything else', () => {
    const blind = open(null);
    blind.fail();
    expect([blind.reload.mock.calls.length, blind.said.length]).toEqual([0, 1]);
    const one = open();
    for (const target of [{}, { tagName: 'IMG', src: '/program/x.png' }, { tagName: 'SCRIPT', src: 'https://challenges.cloudflare.com/turnstile/v0/api.js' }, { tagName: 'LINK', href: '/icon.svg' }]) one.fail(target);
    expect([one.timers, one.root.style.cssText]).toEqual([[], '']);
  });
});
