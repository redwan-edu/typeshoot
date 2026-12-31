/**
 * Everything the server can do. It only knows web standards, a database and a door, so the same code runs on Cloudflare,
 * on your own computer and in the tests.
 */
import { DIFFICULTIES } from '../src/config/tuning';
import { BATCH, PERIODS, PLACES, type Bests, type DatedSettings, type Entry, type SyncReply, type SyncRequest } from '../src/data/protocol';
import type { Door } from './door';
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
  /** False if `who` has asked for too much lately. */
  allow(who: string): Promise<boolean>;
}

const MAX_BODY = 64 * 1024;
const MAX_SETTINGS = 2000;
/** Runs one player can send in a day. */
export const RUNS_PER_DAY = 400;
const DAY = 86_400_000;
/** The game didn't exist before. */
const FIRST = Date.UTC(2026, 0, 1);

/** Midnight in London at the start of the week, in milliseconds since 1970. That year began on a Thursday. */
export const mondayOf = (time: number) => time - ((time + 3 * DAY) % (7 * DAY));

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
    if (!(await allow(who))) throw new Refusal(429, 'Too many requests');
    // Other websites can make a browser send something here. They can't hide where it came from.
    if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) throw new Refusal(403, 'Sent from somewhere else');
    const asked = `${request.method} ${url.pathname}`;
    if (asked === 'POST /api/sync') return reply(await sync(request, await door.whoIs(request), services));
    // Everybody may read it, so nobody has to prove anything first.
    if (asked === 'GET /api/leaderboard') return reply(await leaderboard(url.searchParams, await door.whoIs(request), db));
    if (asked === 'DELETE /api/player') {
      const user = await door.whoIs(request);
      if (!user) throw new Refusal(401, 'Not signed in');
      // The runs, bests and settings go with the player.
      const remove = () => db(['delete from players where user_id = ?1', [user]]);
      await remove();
      await door.close(user);
      // Another computer may have sent something in between. From now on it can't.
      await remove();
      return reply({ deleted: true });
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

/** The number of the player this account belongs to. The first time, the player is made. */
async function playerOf(user: string, { db, door }: Services): Promise<number> {
  const look: Query = ['select id from players where user_id = ?1', [user]];
  const [[known]] = (await db(look)) as [{ id: number }[]];
  if (known) return known.id;
  // The proof that you are signed in stays good for a minute. An account that was deleted a moment ago gets no new player.
  if (!(await door.exists(user))) throw new Refusal(401, 'Not signed in');
  const [, [made]] = (await db(['insert into players (user_id, created_at) values (?1, ?2) on conflict (user_id) do nothing', [user, Date.now()]], look)) as [Row[], { id: number }[]];
  return made!.id;
}

async function sync(request: Request, user: string | null, services: Services): Promise<SyncReply> {
  if (!user) throw new Refusal(401, 'Not signed in');
  const { db } = services;
  const { player: meant, nickname, settings, runs = [] } = await readBody(request);
  if (!Array.isArray(runs) || runs.length > BATCH) throw new Refusal(400, 'Too many runs');
  // Another tab has signed in as somebody else. What this one sends belongs to the one before.
  if (meant !== undefined && meant !== user) throw new Refusal(409, 'Somebody else is signed in');
  const player = await playerOf(user, services);
  const now = Date.now();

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
      duration: run.duration, missed: run.missed, version: run.version,
      // A clock that is wrong can't put a run into the future, or before the game existed.
      played_at: run.playedAt >= FIRST && run.playedAt <= now ? Math.round(run.playedAt) : now,
      wpm: typingTime === 0 ? 0 : clean / LETTERS_PER_WORD / (typingTime / 60), accuracy: letters / (letters + typos), tier: reachedBy(run.kills).level,
    });
  });
  if (good.length > 0) {
    const [[today]] = (await db(['select count(*) as sent from runs where player_id = ?1 and received_at > ?2', [player, now - DAY]])) as [[{ sent: number }]];
    if (today.sent + good.length > RUNS_PER_DAY) throw new Refusal(429, 'Too many runs today');
    changes.push(
      [
        `insert into runs (id, player_id, difficulty, score, kills, wpm, accuracy, best_combo, tier, duration, missed, version, played_at, received_at)
         select value ->> 'id', ?1, value ->> 'difficulty', value ->> 'score', value ->> 'kills', value ->> 'wpm', value ->> 'accuracy', value ->> 'best_combo',
           value ->> 'tier', value ->> 'duration', value -> 'missed', value ->> 'version', value ->> 'played_at', ?3
         from json_each(?2) where true
         on conflict (id) do nothing`,
        [player, JSON.stringify(good), now],
      ],
      // Reads the runs as they are stored, so one that is sent again changes nothing. Each counts for all time (0) and for its week (1).
      [
        `insert into bests (player_id, difficulty, since, run_id, score, played_at)
         select player_id, difficulty, column1 * (played_at - (played_at + ${3 * DAY}) % ${7 * DAY}), id, score, played_at
         from runs, (values (0), (1))
         where player_id = ?1 and id in (select value from json_each(?2))
         on conflict (player_id, difficulty, since) do update set run_id = excluded.run_id, score = excluded.score, played_at = excluded.played_at
           where excluded.score > bests.score or (excluded.score = bests.score and excluded.played_at < bests.played_at)`,
        [player, JSON.stringify(good.map(({ id }) => id))],
      ],
    );
  }

  const name = typeof nickname === 'string' ? acceptNickname(nickname) : null;
  if (name) changes.push(['update players set nickname = ?2 where id = ?1', [player, name]]);
  if (areSettings(settings)) {
    changes.push([
      `insert into settings (player_id, chosen, updated_at) values (?1, ?2, ?3)
       on conflict (player_id) do update set chosen = excluded.chosen, updated_at = excluded.updated_at where excluded.updated_at > settings.updated_at`,
      [player, JSON.stringify(settings.chosen), Math.min(Math.round(settings.at), now)],
    ]);
  }

  const answers = await db(
    ...changes,
    ['select nickname from players where id = ?1', [player]],
    ['select chosen, updated_at as at from settings where player_id = ?1', [player]],
    ['select difficulty, score from bests where player_id = ?1 and since = 0', [player]],
  );
  const [[owner], [saved], bests] = answers.slice(-3) as [Row[], Row[], Row[]];
  return {
    user: { id: user },
    nickname: (owner?.nickname as string | undefined) ?? null,
    nicknameRefused: nickname !== undefined && name === null,
    settings: saved ? ({ chosen: JSON.parse(saved.chosen as string), at: saved.at } as DatedSettings) : null,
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

async function leaderboard(wanted: URLSearchParams, user: string | null, db: Database): Promise<Entry[]> {
  const difficulty = DIFFICULTIES.find((name) => name === wanted.get('difficulty'));
  const period = PERIODS.find((name) => name === wanted.get('period'));
  if (!difficulty || !period) throw new Refusal(400, 'Unknown leaderboard');
  const since = period === 'all' ? 0 : mondayOf(Date.now());
  const columns = 'nickname, bests.score, kills, wpm, accuracy';
  const from = 'from bests join players on players.id = bests.player_id join runs on runs.id = run_id';
  // One entry each: the best run. Nobody appears without a nickname, except you to yourself.
  const [best] = await db([
    `select ${columns}, user_id is ?3 as you ${from}
     where bests.difficulty = ?1 and since = ?2 and (nickname is not null or user_id is ?3)
     order by bests.score desc, bests.played_at, bests.player_id limit ?4`,
    [difficulty, since, user, PLACES],
  ]);
  const entries = best!.map((row, i) => ({ place: i + 1, ...row, you: row.you === 1 })) as unknown as Entry[];
  // Further down there is only you, and how many are ahead has to be counted.
  if (user && entries.length === PLACES && !entries.some(({ you }) => you)) {
    const [[mine]] = (await db([
      `select ${columns}, 1 + (
         select count(*) from bests as ahead join players as others on others.id = ahead.player_id
         where ahead.difficulty = ?1 and ahead.since = ?2 and others.nickname is not null
           and (-ahead.score, ahead.played_at, ahead.player_id) < (-bests.score, bests.played_at, bests.player_id)
       ) as place ${from}
       where bests.difficulty = ?1 and since = ?2 and user_id = ?3`,
      [difficulty, since, user],
    ])) as [Row[]];
    if (mine) entries.push({ ...mine, you: true } as unknown as Entry);
  }
  return entries;
}
