import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../src/core/simulation';
import { ADDRESS, send, shareText } from '../src/score/share';

afterEach(() => vi.unstubAllGlobals());

describe('what you share', () => {
  const run = (points: number, speed: number, fatalWord: string | null) => shareText({ score: { points }, typing: { speed }, fatalWord });
  it('has your points, your speed, the word that killed you and the address', () => {
    expect(run(4170, 27.4, 'kindred')).toBe(`4,170 points at 27 words per minute in TypeShooter.\nKilled by “kindred”.\nCan you type faster? ${ADDRESS}`);
  });
  it('leaves out what there is nothing to say about', () => {
    expect(run(0, 0, null)).toBe(`0 points in TypeShooter.\nCan you type faster? ${ADDRESS}`);
  });
  it('blames a word that was there when you died', () => {
    let seed = 5;
    const sim = new Simulation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
    const seen = new Set<string>();
    for (let i = 0; i < 60 * 600 && !sim.death; i++) {
      for (const z of sim.zombies) for (const word of z.words) seen.add(word.text);
      if (sim.shield) seen.add(sim.shield.word.text);
      expect(sim.fatalWord).toBeNull();
      sim.update(1 / 60);
    }
    expect(sim.death).not.toBeNull();
    expect(seen).toContain(sim.fatalWord);
  });
  it('goes to the clipboard, or to the phone’s own window', async () => {
    const [writeText, share] = [vi.fn(async () => {}), vi.fn(async () => {})];
    vi.stubGlobal('navigator', { clipboard: { writeText }, share });
    expect(await send('a')).toBe('copied');
    expect(await send('b', true)).toBe('sent');
    expect([writeText.mock.calls, share.mock.calls]).toEqual([[['a']], [[{ text: 'b' }]]]);
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('no')) } });
    expect(await send('c', true)).toBe('failed');
  });
});

describe('the address in other people’s posts', () => {
  it('comes with a title, a sentence and a picture that exists', () => {
    const page = readFileSync('index.html', 'utf8');
    for (const name of ['og:title', 'og:description', 'og:url', 'og:image']) expect(page).toContain(`property="${name}"`);
    const picture = page.match(/og:image" content="([^"]+)"/)![1]!;
    expect(picture.startsWith(`${ADDRESS}/`)).toBe(true);
    expect(existsSync(`public${picture.slice(ADDRESS.length)}`)).toBe(true);
  });
});
