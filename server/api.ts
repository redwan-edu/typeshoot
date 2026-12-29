/**
 * Everything the server can do. It only knows web standards and a database, so the same code runs on Cloudflare,
 * on your own computer and in the tests.
 */
import { DIFFICULTIES } from '../src/config/tuning';
import { BATCH, PERIODS, PLACES, isKey, type Bests, type DatedSettings, type Entry, type SyncReply, type SyncRequest } from '../src/data/protocol';
import { acceptNickname } from './names';
import { reachedBy } from '../src/config/levels';
import { impossible, readRun } from './rules';

export type Row = Record<string, unknown>;
export type Query = readonly [text: string, values: unknown[]];
/** Runs queries in order. Either all of them count, or none. */
export type Database = (...queries: Query[]) => Promise<Row[][]>;

export interface Services {
  db: Database;
  /** False if `who` has asked for too much lately. */
  allow(who: string): Promise<boolean>;
}

const MAX_BODY = 64 * 1024;
const MAX_SETTINGS = 2000;
/** Runs one player can send in a day. */
export const RUNS_PER_DAY = 400;

class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function handle(request: Request, services: Services): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (url.pathname === '/api/hello' && request.method === 'GET') return new Response(null, { status: 204 });
    if (!(await services.allow(request.headers.get('cf-connecting-ip') ?? 'local'))) throw new Refusal(429, 'Too many requests');
    if (url.pathname === '/api/sync' && request.method === 'POST') return reply(await sync(request, services.db));
    if (url.pathname === '/api/leaderboard' && request.method === 'GET') return reply(await leaderboard(url.searchParams, request, services.db));
    if (url.pathname === '/api/player' && request.method === 'DELETE') {
      // Runs and settings go with the player.
      await services.db(['delete from players where key_hash = $1', [await fingerprint(keyOf(request))]]);
      return new Response(null, { status: 204 });
    }
    throw new Refusal(404, 'Not found');
  } catch (error) {
    if (error instanceof Refusal) return reply({ error: error.message }, error.status);
    console.error(JSON.stringify({ message: 'request failed', path: url.pathname, error: error instanceof Error ? error.message : String(error) }));
    return reply({ error: 'Something went wrong' }, 500);
  }
}

function reply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}

function keyOf(request: Request): string {
  const key = /^Bearer (\w+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  if (!isKey(key)) throw new Refusal(401, 'Unknown player');
  return key;
}

/** The database only keeps this, so nobody who reads it can play as you. */
async function fingerprint(key: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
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

async function sync(request: Request, db: Database): Promise<SyncReply> {
  const hash = await fingerprint(keyOf(request));
  const { create, nickname, settings, runs = [], joining } = await readBody(request);
  if (!Array.isArray(runs) || runs.length > BATCH) throw new Refusal(400, 'Too many runs');

  const find: Query = ['select id from players where key_hash = $1', [hash]];
  const found = create === true ? (await db(['insert into players (key_hash) values ($1) on conflict (key_hash) do nothing', [hash]], find))[1]! : (await db(find))[0]!;
  const player = found[0]?.id;
  if (!player) throw new Refusal(401, 'Unknown player');

  if (typeof joining === 'string' && isKey(joining)) {
    const old = await fingerprint(joining);
    if (old !== hash) {
      await db(
        ['update runs set player_id = $1 where player_id = (select id from players where key_hash = $2)', [player, old]],
        ['delete from players where key_hash = $1', [old]],
      );
    }
  }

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
    const { letters, typos, typingTime } = run;
    good.push({
      id: run.id, difficulty: run.difficulty, score: run.score, kills: run.kills, best_combo: run.bestCombo,
      duration: run.duration, missed: run.missed, version: run.version, played_at: run.playedAt / 1000,
      wpm: typingTime === 0 ? 0 : letters / 5 / (typingTime / 60), accuracy: letters / (letters + typos), tier: reachedBy(run.kills).level,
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

async function leaderboard(wanted: URLSearchParams, request: Request, db: Database): Promise<Entry[]> {
  const difficulty = DIFFICULTIES.find((name) => name === wanted.get('difficulty'));
  const period = PERIODS.find((name) => name === wanted.get('period'));
  if (!difficulty || !period) throw new Refusal(400, 'Unknown leaderboard');
  const me = request.headers.has('authorization') ? await fingerprint(keyOf(request)) : '';
  // One entry each: the best run. Nobody appears without a nickname, except you to yourself.
  const [entries] = await db([
    `with best as (
       select distinct on (runs.player_id) players.nickname, players.key_hash = $2 as you, score, kills, wpm, accuracy, played_at
       from runs join players on players.id = runs.player_id
       where difficulty = $1 and (players.nickname is not null or players.key_hash = $2)
         and ($3 = 'all' or played_at >= date_trunc('week', now(), 'UTC'))
       order by runs.player_id, score desc, played_at
     ), placed as (
       select row_number() over (order by score desc, played_at, nickname)::int as place, * from best
     )
     select place, nickname, score, kills, wpm, accuracy, you from placed where place <= $4 or you order by place`,
    [difficulty, me, period, PLACES],
  ]);
  return entries as unknown as Entry[];
}
