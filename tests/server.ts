import { readFileSync, readdirSync } from 'node:fs';
import { getPlatformProxy } from 'wrangler';
import { handle, type Database, type Row } from '../server/api';
import type { Door } from '../server/door';
import type { Run, SyncReply, SyncRequest } from '../src/data/protocol';

const HOME = 'http://localhost';
/** As much of D1 as is needed here. Its own types belong to Cloudflare's world and don't get along with the browser's. */
interface Statement {
  bind(...values: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
}
interface D1 {
  prepare(text: string): Statement;
  batch<T>(statements: Statement[]): Promise<{ results: T[] }[]>;
}

/** The real server with a real D1 in memory. Only the door is a stand-in for Clerk: the proof of who you are is simply your ID. */
export async function startServer() {
  const { env, dispose } = await getPlatformProxy<{ DB: D1 }>({ persist: false, envFiles: [] });
  const sql = async <T = Row>(text: string, ...values: unknown[]) => (await env.DB.prepare(text).bind(...values).all<T>()).results;
  for (const name of readdirSync('server/migrations').sort()) {
    const text = readFileSync(`server/migrations/${name}`, 'utf8').replace(/--.*$/gm, '');
    await env.DB.batch(text.split(';').filter((one) => one.trim()).map((one) => env.DB.prepare(one)));
  }
  const db: Database = async (...queries) => (await env.DB.batch<Row>(queries.map(([text, values]) => env.DB.prepare(text).bind(...values)))).map(({ results }) => results);
  const door: Door = {
    whoIs: async (request) => {
      const id = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;
      return id && (server.accounts.has(id) || server.proofs.has(id)) ? id : null;
    },
    exists: async (user) => server.accounts.has(user),
    close: async (user) => {
      await server.meanwhile();
      server.accounts.delete(user);
    },
  };
  let made = 0;
  const server = {
    sql,
    dispose,
    allowed: true,
    /** Everybody who has an account at Clerk. */
    accounts: new Set<string>(),
    /** Proofs that are still good for a minute, though the account is gone. */
    proofs: new Set<string>(),
    /** While Clerk deletes an account. */
    meanwhile: async () => {},
    /** Stands in for the browser's own `fetch`, which adds the last two headers by itself. */
    fetch: (address: string, options: RequestInit = {}): Promise<Response> => {
      const request = new Request(new URL(address, HOME), options);
      if (!request.headers.has('origin')) request.headers.set('origin', HOME);
      if (typeof options.body === 'string') request.headers.set('content-length', `${Buffer.byteLength(options.body)}`);
      return handle(request, { db, door, allow: async () => server.allowed });
    },
    as: (user: string | null) => (address: string, options: RequestInit = {}) => {
      const headers = new Headers(options.headers);
      if (user) headers.set('authorization', `Bearer ${user}`);
      return server.fetch(address, { ...options, headers });
    },
    sync: (user: string | null, body: SyncRequest = {}) => server.as(user)('/api/sync', { method: 'POST', body: JSON.stringify(body) }),
    count: async (table: string) => (await sql<{ n: number }>(`select count(*) as n from ${table}`))[0]!.n,
    /** Creates an account and returns its ID. */
    account: () => {
      const id = `user_${++made}`;
      server.accounts.add(id);
      return id;
    },
    /** Creates an account and a player, and returns the ID of the account. */
    player: async (body: SyncRequest = {}) => {
      const user = server.account();
      const answer = await server.sync(user, body);
      if (!answer.ok) throw new Error(`${answer.status}`);
      return user;
    },
    reset: async () => {
      Object.assign(server, { allowed: true, meanwhile: async () => {} });
      server.accounts.clear();
      server.proofs.clear();
      await sql('delete from players');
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
