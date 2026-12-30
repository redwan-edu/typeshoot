import { PGlite } from '@electric-sql/pglite';
import { handle, type Database } from '../server/api';
import type { Door, User } from '../server/door';
import { applyMigrations } from '../server/migrations.mjs';
import type { Run, SyncReply, SyncRequest } from '../src/data/protocol';

const HOME = 'http://localhost';
/** The part of Neon Auth's tables that the game has to do with. */
const ACCOUNTS = `
  create schema neon_auth;
  create table neon_auth."user" (id uuid primary key default gen_random_uuid(), email text not null unique);
  create table neon_auth.verification (identifier text not null);`;

/** The real server with a real Postgres in memory. Only the door is a stand-in: who you are is simply written in a cookie. */
export async function startServer() {
  const pg = new PGlite();
  await pg.exec(ACCOUNTS);
  await applyMigrations({ run: (text: string) => pg.exec(text), rows: async (text: string) => (await pg.query<{ name: string }>(text)).rows });
  const db: Database = (...queries) => pg.transaction(async (tx) => {
    const answers = [];
    for (const [text, values] of queries) answers.push((await tx.query<Record<string, unknown>>(text, values)).rows);
    return answers;
  });
  const known = async (request: Request): Promise<User | null> => {
    const id = /user=([\w-]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
    return id ? ((await pg.query<User>('select id, email from neon_auth."user" where id = $1', [id])).rows[0] ?? null) : null;
  };
  const door: Door = {
    admit: async () => new Response(null, { status: 204, headers: { 'set-cookie': 'human=1' } }),
    passOf: async (request) => (/human=1/.test(request.headers.get('cookie') ?? '') ? 'pass' : null),
    whoIs: async (request) => ({ user: await known(request), cookies: ['seen=1'] }),
    account: async (_, path) => {
      server.passedOn.push(path);
      return Response.json({ ok: true }, { headers: path === 'sign-out' ? { 'set-cookie': 'user=; Max-Age=0' } : {} });
    },
    welcome: async () => new Response(null, { status: 303, headers: { location: '/?player' } }),
    farewell: ['user=; Max-Age=0'],
  };
  const server = {
    pg,
    allowed: { anything: true, account: true },
    /** What went to Neon Auth. */
    passedOn: [] as string[],
    /** Stands in for the browser's own `fetch`, which adds the last three headers by itself. */
    fetch: (address: string, options: RequestInit = {}, cookie = 'human=1'): Promise<Response> => {
      const request = new Request(new URL(address, HOME), options);
      if (!request.headers.has('origin')) request.headers.set('origin', HOME);
      request.headers.set('cookie', cookie);
      if (typeof options.body === 'string') request.headers.set('content-length', `${Buffer.byteLength(options.body)}`);
      return handle(request, { db, door, allow: async (_, what) => server.allowed[what] });
    },
    as: (user: string | null) => (address: string, options: RequestInit = {}) => server.fetch(address, options, `human=1${user ? `; user=${user}` : ''}`),
    sync: (user: string | null, body: SyncRequest = {}) => server.as(user)('/api/sync', { method: 'POST', body: JSON.stringify(body) }),
    count: async (table: string) => (await pg.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n,
    /** Creates an account and returns its ID. */
    account: async (email = `${crypto.randomUUID()}@example.com`) => (await pg.query<{ id: string }>('insert into neon_auth."user" (email) values ($1) returning id', [email])).rows[0]!.id,
    /** Creates an account and a player, and returns the ID of the account. */
    player: async (body: SyncRequest = {}) => {
      const user = await server.account();
      const answer = await server.sync(user, body);
      if (!answer.ok) throw new Error(`${answer.status}`);
      return user;
    },
    reset: async () => {
      server.allowed = { anything: true, account: true };
      server.passedOn = [];
      await pg.exec('truncate neon_auth."user", neon_auth.verification cascade');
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
