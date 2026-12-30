/**
 * Everything the server can do. It only knows web standards, a database and a door, so the same code runs on Cloudflare,
 * on your own computer and in the tests.
 */
import { DIFFICULTIES } from '../src/config/tuning';
import { BATCH, PERIODS, PLACES, type Bests, type DatedSettings, type Entry, type SyncReply, type SyncRequest } from '../src/data/protocol';
import { ACCOUNT_PATHS, type Door, type User } from './door';
import { acceptNickname } from './names';
import { reachedBy } from '../src/config/levels';
import { LETTERS_PER_WORD } from '../src/score/typingStats';
import { impossible, readRun } from './rules';

export type Row = Record<string, unknown>;
export type Query = readonly [text: string, values: unknown[]];
/** Runs queries in order. Either all of them count, or none. */
export type Database = (...queries: Query[]) => Promise<Row[][]>;

export interface Services {
  db: Database;
  door: Door;
  /** False if `who` has asked for too much lately. Signing in is limited much more than everything else. */
  allow(who: string, what: 'anything' | 'account'): Promise<boolean>;
}

const MAX_BODY = 64 * 1024;
const MAX_SETTINGS = 2000;
const MAX_ACCOUNT = 4 * 1024;
/** Runs one player can send in a day. */
export const RUNS_PER_DAY = 400;

class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function handle(request: Request, services: Services): Promise<Response> {
  const url = new URL(request.url);
  const { db, door, allow } = services;
  try {
    const who = request.headers.get('cf-connecting-ip') ?? 'local';
    if (!(await allow(who, 'anything'))) throw new Refusal(429, 'Too many requests');
    // Other websites can make a browser send something here, with your cookies. They can't hide where it came from.
    if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) throw new Refusal(403, 'Sent from somewhere else');
    const asked = `${request.method} ${url.pathname}`;
    if (asked === 'POST /api/human') return await door.admit(request);
    if (asked === 'GET /api/welcome') return await door.welcome(request);
    if (url.pathname.startsWith('/api/auth/')) return await account(request, url.pathname.slice('/api/auth/'.length), who, services);
    if (asked === 'POST /api/sync') {
      const { user, cookies } = await door.whoIs(request, false);
      return reply(await sync(request, user, db), 200, cookies);
    }
    if (asked === 'GET /api/leaderboard') {
      // Everybody may read it, so nobody has to prove anything first.
      const { user, cookies } = await door.whoIs(request, false);
      return reply(await leaderboard(url.searchParams, user, db), 200, cookies);
    }
    if (asked === 'DELETE /api/player') {
      const { user } = await door.whoIs(request, true);
      if (!user) throw new Refusal(401, 'Not signed in');
      // Neon Auth keeps its accounts in this database. The player, runs, settings and sessions go with the account.
      await db(
        ['delete from neon_auth."user" where id = $1', [user.id]],
        [`delete from neon_auth.verification where right(identifier, length($1) + 5) = '-otp-' || $1`, [user.email]],
      );
      return reply({ deleted: true }, 200, door.farewell);
    }
    throw new Refusal(404, 'Not found');
  } catch (error) {
    if (error instanceof Refusal) return reply({ error: error.message }, error.status);
    console.error(JSON.stringify({ message: 'request failed', path: url.pathname, error: error instanceof Error ? error.message : String(error) }));
    return reply({ error: 'Something went wrong' }, 500);
  }
}

/** The game sees this answer, lets Turnstile look again and repeats its question. */
async function human(request: Request, door: Door): Promise<string> {
  const pass = await door.passOf(request);
  if (!pass) throw new Refusal(403, 'human');
  return pass;
}

async function account(request: Request, path: string, who: string, { door, allow }: Services): Promise<Response> {
  if (!Object.hasOwn(ACCOUNT_PATHS, path) || ACCOUNT_PATHS[path] !== request.method) throw new Refusal(404, 'Not found');
  if (request.method === 'POST' && path !== 'sign-out') {
    const pass = await human(request, door);
    // One pass is of no use to many computers, nor many passes to one.
    if (!(await allow(who, 'account')) || !(await allow(pass, 'account'))) throw new Refusal(429, 'Too many requests');
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_ACCOUNT) throw new Refusal(413, 'Too large');
  const answer = await door.account(request, path);
  answer.headers.set('cache-control', 'no-store');
  return answer;
}

function reply(body: unknown, status = 200, cookies: readonly string[] = []): Response {
  const answer = Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  for (const cookie of cookies) answer.headers.append('set-cookie', cookie);
  return answer;
}

async function readBody(request: Request): Promise<SyncRequest> {
  const size = Number(request.headers.get('content-length') ?? NaN);
  if (!(size <= MAX_BODY)) throw new Refusal(413, 'Too large');
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new Refusal(400, 'Not readable');
  }
  if (typeof body !== 'object' || body === null) throw new Refusal(400, 'Not readable');
  return body;
}

async function sync(request: Request, user: User | null, db: Database): Promise<SyncReply> {
  if (!user) throw new Refusal(401, 'Not signed in');
  const { player: meant, nickname, settings, runs = [] } = await readBody(request);
  if (!Array.isArray(runs) || runs.length > BATCH) throw new Refusal(400, 'Too many runs');
  // Another tab has signed in as somebody else. What this one sends belongs to the one before.
  if (meant !== undefined && meant !== user.id) throw new Refusal(409, 'Somebody else is signed in');

  // The first time, the player is made. An account that was deleted a moment ago gets none.
  const [, found] = await db(
    ['insert into players (user_id) select id from neon_auth."user" where id = $1 on conflict (user_id) do nothing', [user.id]],
    ['select id from players where user_id = $1', [user.id]],
  );
  const player = found![0]?.id;
  if (!player) throw new Refusal(401, 'Not signed in');

  const changes: Query[] = [];
  const refused: Record<string, string> = {};
  const good: Row[] = [];
  (runs as unknown[]).forEach((sent, i) => {
    const run = readRun(sent);
    const problem = run ? impossible(run) : 'damaged';
    if (!run || problem) {
      const id: unknown = (sent as Row | null)?.id;
      refused[typeof id === 'string' ? id.slice(0, 36) : `${i}`] = problem!;
      return;
    }
    const { letters, typos, clean = letters, typingTime } = run;
    good.push({
      id: run.id, difficulty: run.difficulty, score: run.score, kills: run.kills, best_combo: run.bestCombo,
      duration: run.duration, missed: run.missed, version: run.version, played_at: run.playedAt / 1000,
      wpm: typingTime === 0 ? 0 : clean / LETTERS_PER_WORD / (typingTime / 60), accuracy: letters / (letters + typos), tier: reachedBy(run.kills).level,
    });
  });
  if (good.length > 0) {
    const [[today]] = (await db([`select count(*)::int as sent from runs where player_id = $1 and received_at > now() - interval '1 day'`, [player]])) as [[{ sent: number }]];
    if (today.sent + good.length > RUNS_PER_DAY) throw new Refusal(429, 'Too many runs today');
    // A clock that is wrong can't put a run into the future, or before the game existed.
    changes.push([
      `insert into runs (id, player_id, difficulty, score, kills, wpm, accuracy, best_combo, tier, duration, missed, version, played_at)
       select id, $1, difficulty, score, kills, wpm, accuracy, best_combo, tier, duration, missed, version,
         case when played_at between extract(epoch from timestamptz '2026-01-01') and extract(epoch from now()) then to_timestamp(played_at) else now() end
       from jsonb_to_recordset($2::jsonb) as sent (id uuid, difficulty text, score int, kills int, wpm real, accuracy real,
         best_combo int, tier smallint, duration real, missed jsonb, version text, played_at float8)
       on conflict (id) do nothing`,
      [player, JSON.stringify(good)],
    ]);
  }

  const name = typeof nickname === 'string' ? acceptNickname(nickname) : null;
  if (name) changes.push(['update players set nickname = $2 where id = $1', [player, name]]);
  if (areSettings(settings)) {
    changes.push([
      `insert into settings (player_id, chosen, updated_at) values ($1, $2::jsonb, least(to_timestamp($3::float8 / 1000), now()))
       on conflict (player_id) do update set chosen = excluded.chosen, updated_at = excluded.updated_at where excluded.updated_at > settings.updated_at`,
      [player, JSON.stringify(settings.chosen), settings.at],
    ]);
  }

  const answers = await db(
    ...changes,
    ['select nickname from players where id = $1', [player]],
    ['select chosen, extract(epoch from updated_at)::float8 * 1000 as at from settings where player_id = $1', [player]],
    ['select difficulty, max(score) as score from runs where player_id = $1 group by difficulty', [player]],
  );
  const [[owner], [saved], bests] = answers.slice(-3) as [Row[], Row[], Row[]];
  return {
    user,
    nickname: (owner?.nickname as string | undefined) ?? null,
    nicknameRefused: nickname !== undefined && name === null,
    settings: saved ? ({ chosen: saved.chosen, at: Math.round(saved.at as number) } as DatedSettings) : null,
    bests: Object.fromEntries(bests.map(({ difficulty, score }) => [difficulty, score])) as Bests,
    refused,
  };
}

/** The game itself tidies up what is inside. Here it only has to be small and simple. */
function areSettings(sent: unknown): sent is DatedSettings {
  if (typeof sent !== 'object' || sent === null) return false;
  const { chosen, at } = sent as Record<keyof DatedSettings, unknown>;
  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0 || typeof chosen !== 'object' || chosen === null || Array.isArray(chosen)) return false;
  return Object.values(chosen).every((value) => ['string', 'number', 'boolean'].includes(typeof value)) && JSON.stringify(chosen).length <= MAX_SETTINGS;
}

async function leaderboard(wanted: URLSearchParams, user: User | null, db: Database): Promise<Entry[]> {
  const difficulty = DIFFICULTIES.find((name) => name === wanted.get('difficulty'));
  const period = PERIODS.find((name) => name === wanted.get('period'));
  if (!difficulty || !period) throw new Refusal(400, 'Unknown leaderboard');
  // One entry each: the best run. Nobody appears without a nickname, except you to yourself.
  const [entries] = await db([
    `with best as (
       select distinct on (runs.player_id) players.nickname, coalesce(players.user_id = $2, false) as you, score, kills, wpm, accuracy, played_at
       from runs join players on players.id = runs.player_id
       where difficulty = $1 and (players.nickname is not null or players.user_id = $2)
         and ($3 = 'all' or played_at >= date_trunc('week', now(), 'UTC'))
       order by runs.player_id, score desc, played_at
     ), placed as (
       select row_number() over (order by score desc, played_at, nickname)::int as place, * from best
     )
     select place, nickname, score, kills, wpm, accuracy, you from placed where place <= $4 or you order by place`,
    [difficulty, user?.id ?? null, period, PLACES],
  ]);
  return entries as unknown as Entry[];
}
