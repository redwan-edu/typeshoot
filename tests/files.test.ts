import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFile } from '../src/data/files';

const answers = (...list: (() => Response | Promise<Response>)[]) => {
  const fetch = vi.fn(() => Promise.resolve().then(list[Math.min(fetch.mock.calls.length, list.length) - 1]!));
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return fetch;
};
const text = (answer: Response) => answer.text();
const cut = () => new Response(new ReadableStream({ start: (stream) => stream.error(new TypeError('Failed to fetch')) }));
const lost = () => Promise.reject(new TypeError('Failed to fetch'));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a file', () => {
  it('is asked for again when the connection breaks, also in the middle of it', async () => {
    const fetch = answers(lost, cut, () => new Response('busy', { status: 503 }), () => new Response('here'));
    expect(await readFile('/a', text, [1, 1, 1])).toBe('here');
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('is given up in the end', async () => {
    const fetch = answers(cut);
    await expect(readFile('/a', text, [1, 1])).rejects.toThrow('Failed to fetch');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('that doesn’t exist is asked for only once', async () => {
    const fetch = answers(() => new Response('', { status: 404 }));
    await expect(readFile('/a', text, [1, 1])).rejects.toThrow('/a: 404');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('is loaded this way everywhere in the game', () => {
    const own = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts') && /\bfetch\(|loadAsync\(/.test(readFileSync(`src/${file}`, 'utf8')));
    // The other three talk to the server, which has its own way to try again.
    expect(own.map((file) => file.replaceAll('\\', '/')).sort()).toEqual(['data/files.ts', 'data/human.ts', 'data/server.ts', 'main.ts']);
  });
});
