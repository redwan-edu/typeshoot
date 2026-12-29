import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CREDITS } from '../src/ui/credits';

it('names everyone in the game whose licence asks for it', () => {
  const written = readFileSync('CREDITS.md', 'utf8');
  const shown = CREDITS.flatMap(({ items }) => items);
  const models = [...written.matchAll(/https:\/\/sketchfab\.com\/3d-models\/[\w-]+/g)].map(([url]) => url);
  expect(models.length).toBeGreaterThan(12);
  for (const url of models) expect(shown.map(({ from }) => from)).toContain(url);
  for (const { from, by } of shown.filter((one) => one.from.includes('sketchfab.com'))) {
    expect(models).toContain(from);
    expect(written).toContain(by);
  }
  expect(shown.map(({ from }) => from)).toContain('https://zenodo.org/records/8127870');
  for (const { from } of CREDITS.find(({ title }) => title === 'Music')!.items) expect(written).toContain(from);
});
