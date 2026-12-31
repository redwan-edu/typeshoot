import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Simulation } from '../src/core/simulation';
import { ADDRESS, POSTS, canSend, copyPicture, send, sendPicture, shareText } from '../src/score/share';

afterEach(() => vi.unstubAllGlobals());

describe('what you share', () => {
  const run = (points: number, speed: number) => shareText({ score: { points }, typing: { speed } });
  it('has your points, your speed, the name of the game and its address', () => {
    expect(run(4170, 27.4)).toBe(`I scored 4,170 points at 27 words per minute in TypeShooter. Can you type faster?\n${ADDRESS}`);
  });
  it('leaves out what there is nothing to say about', () => {
    expect(run(0, 0)).toBe(`I scored 0 points in TypeShooter. Can you type faster?\n${ADDRESS}`);
  });
  it.each(Object.entries(POSTS))('arrives complete at %s', (_, post) => {
    const address = new URL(post(run(4170, 27.4)));
    expect(address.protocol).toBe('https:');
    expect(address.searchParams.get('text')).toBe(run(4170, 27.4));
  });
  it('is a picture together with the text, where the browser can send both', async () => {
    const picture = new File(['x'], 'typeshooter-4170.png', { type: 'image/png' });
    const share = vi.fn(async (_: ShareData) => {});
    vi.stubGlobal('navigator', { canShare: ({ files }: ShareData) => files?.[0]?.type === 'image/png', share });
    expect(canSend(picture)).toBe(true);
    expect(await sendPicture(picture, 'a')).toBe(true);
    expect(share.mock.calls).toEqual([[{ files: [picture], text: 'a' }]]);
    // Closing the window is fine. Anything else is not.
    share.mockRejectedValueOnce(Object.assign(new Error(), { name: 'AbortError' }));
    expect(await sendPicture(picture, 'a')).toBe(true);
    share.mockRejectedValueOnce(Object.assign(new Error(), { name: 'NotAllowedError' }));
    expect(await sendPicture(picture, 'a')).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(canSend(picture)).toBe(false);
  });
  it('goes to the clipboard as a picture, not as text', async () => {
    const write = vi.fn(async (_: unknown[]) => {});
    vi.stubGlobal('ClipboardItem', class { constructor(readonly parts: Record<string, Blob>) {} });
    vi.stubGlobal('navigator', { clipboard: { write } });
    const picture = new Blob(['x'], { type: 'image/png' });
    expect(await copyPicture(picture)).toBe(true);
    expect(write.mock.calls).toEqual([[[{ parts: { 'image/png': picture } }]]]);
    write.mockRejectedValueOnce(new Error('no'));
    expect(await copyPicture(picture)).toBe(false);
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
