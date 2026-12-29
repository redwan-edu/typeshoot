import { readFileSync, readdirSync } from 'node:fs';

/** Brings a database up to date: runs every file in the folder `migrations` that it has not had yet, in order. */
export async function applyMigrations({ run, rows }) {
  await run('create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await rows('select name from migrations')).map(({ name }) => name));
  const folder = new URL('migrations/', import.meta.url);
  const fresh = readdirSync(folder).filter((name) => /^\d{3}_\w+\.sql$/.test(name) && !done.has(name)).sort();
  // Each one counts completely or not at all.
  for (const name of fresh) await run(`begin;\n${readFileSync(new URL(name, folder), 'utf8')}\ninsert into migrations (name) values ('${name}');\ncommit;`);
  return fresh;
}
