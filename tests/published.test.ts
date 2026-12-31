import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KEYS } from '../src/data/account';

const files = (folder: string) => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(ts|js|mjs|css|html|json|jsonc|sql)$/.test(name)).map((name) => `${folder}/${name}`);

describe('what gets published', () => {
  it('contains nothing of the server and no key that is secret', () => {
    const game = [...files('src'), 'index.html'].map((name) => [name, readFileSync(name, 'utf8')] as const);
    expect(game.length).toBeGreaterThan(50);
    for (const [name, text] of game) {
      expect(text, name).not.toMatch(/CLERK_SECRET_KEY|sk_(live|test)_|DATABASE_URL|postgres(ql)?:\/\//);
      expect(text, name).not.toMatch(/from ['"][./]*\/server\//);
    }
  });

  it('and no password is written down anywhere in the project', () => {
    for (const name of [...files('server'), 'wrangler.jsonc', 'vite.config.ts', 'package.json']) expect(readFileSync(name, 'utf8'), name).not.toMatch(/sk_(live|test)_\w|postgres(ql)?:\/\/[^\s'"]*:[^\s'"]*@/);
    // Git must never see the file that holds the real one.
    expect(execFileSync('git', ['check-ignore', '.env', '.dev.vars'], { encoding: 'utf8' }).trim().split(/\r?\n/)).toEqual(['.env', '.dev.vars']);
  });

  // Without this the browser blocks the form for signing in, though everything works while developing.
  it.skipIf(!KEYS.online)('lets the browser load the form for signing in', () => {
    expect(KEYS.online).toMatch(/^pk_live_/);
    const host = `https://${atob(KEYS.online.slice('pk_live_'.length)).replace('$', '')}`;
    const rules = readFileSync('public/_headers', 'utf8');
    for (const kind of ['script-src', 'connect-src']) expect(new RegExp(`${kind} ([^;]*)`).exec(rules)?.[1]?.split(' '), kind).toContain(host);
  });
});
