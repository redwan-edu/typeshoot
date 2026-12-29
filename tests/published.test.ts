import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const files = (folder: string) => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(ts|js|mjs|css|html|json|jsonc|sql)$/.test(name)).map((name) => `${folder}/${name}`);

describe('what gets published', () => {
  it('contains nothing of the server and no address of the database', () => {
    const game = [...files('src'), 'index.html'].map((name) => [name, readFileSync(name, 'utf8')] as const);
    expect(game.length).toBeGreaterThan(50);
    for (const [name, text] of game) {
      expect(text, name).not.toMatch(/DATABASE_URL|postgres(ql)?:\/\/|neon\.tech/);
      expect(text, name).not.toMatch(/from ['"][./]*\/server\//);
    }
  });

  it('and no password is written down anywhere in the project', () => {
    for (const name of [...files('server'), 'wrangler.jsonc', 'vite.config.ts', 'package.json']) expect(readFileSync(name, 'utf8'), name).not.toMatch(/postgres(ql)?:\/\/[^\s'"]*:[^\s'"]*@/);
    // Git must never see the file that holds the real one.
    expect(execFileSync('git', ['check-ignore', '.env', '.dev.vars'], { encoding: 'utf8' }).trim().split(/\r?\n/)).toEqual(['.env', '.dev.vars']);
  });
});
