import { PGlite } from '@electric-sql/pglite';
import { handle, type Database } from '../server/api';
import { applyMigrations } from '../server/migrations.mjs';
import { newKey, type Run, type SyncReply, type SyncRequest } from '../src/data/protocol';

/** The real server with a real Postgres in memory. */
export async function startServer() {
  const pg = new PGlite();
  await applyMigrations({ run: (text: string) => pg.exec(text), rows: async (text: string) => (await pg.query<{ name: string }>(text)).rows });
  const db: Database = (...queries) => pg.transaction(async (tx) => {
    const answers = [];
    for (const [text, values] of queries) answers.push((await tx.query<Record<string, unknown>>(text, values)).rows);
    return answers;
  });
  const server = {
    pg,
    allowed: true,
    /** Stands in for the browser's own `fetch`. */
    fetch: (address: string, options: RequestInit = {}): Promise<Response> => {
      const request = new Request(new URL(address, 'http://localhost'), options);
      // A browser adds this by itself.
      if (typeof options.body === 'string') request.headers.set('content-length', `${Buffer.byteLength(options.body)}`);
      return handle(request, { db, allow: async () => server.allowed });
    },
    sync: (key: string, body: SyncRequest = {}) => server.fetch('/api/sync', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) }),
    count: async (table: string) => (await pg.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n,
    /** Creates a player, and returns the key. */
    player: async (body: SyncRequest = {}) => {
      const key = newKey();
      const answer = await server.sync(key, { create: true, ...body });
      if (!answer.ok) throw new Error(`${answer.status}`);
      return key;
    },
  };
  return server;
}
export type TestServer = Awaited<ReturnType<typeof startServer>>;

export const readSync = async (response: Response) => (await response.json()) as SyncReply;

/** An ordinary run of two minutes. Its score is `score` unless that would be impossible. */
export function aRun(changes: Partial<Run> = {}): Run {
  return { id: crypto.randomUUID(), difficulty: 'normal', score: 9000, kills: 30, letters: 240, typos: 12, typingTime: 100, bestCombo: 60, duration: 120, missed: { q: 3, z: 1 }, version: '0.9.0', playedAt: Date.now() - 60_000, ...changes };
}
