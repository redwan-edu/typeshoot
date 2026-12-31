import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import moved from '../server/moved';
import { ADDRESS } from '../src/score/share';

describe('the address of the game', () => {
  it('is the same everywhere', () => {
    expect(ADDRESS).toBe(`https://${/"name": "([^"]+)"/.exec(readFileSync('wrangler.jsonc', 'utf8'))![1]}.doddlesoft.workers.dev`);
    for (const file of ['index.html', 'README.md']) {
      const found = readFileSync(file, 'utf8').match(/https:\/\/[\w-]+\.doddlesoft\.workers\.dev/g)!;
      expect(new Set(found), file).toEqual(new Set([ADDRESS]));
    }
  });

  it('is where the old one sends you, to the same page', () => {
    const answer = moved.fetch(new Request('https://typeshoot.doddlesoft.workers.dev/privacy.html?a=1'));
    expect(answer.status).toBe(301);
    expect(answer.headers.get('location')).toBe(`${ADDRESS}/privacy.html?a=1`);
  });
});
