import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RUNS_PER_DAY } from '../server/api';
import { BATCH, PLACES, newKey, type Entry, type Period } from '../src/data/protocol';
import { aRun, readSync, startServer, type TestServer } from './server';

vi.setConfig({ testTimeout: 20_000, hookTimeout: 60_000 });

let server: TestServer;
beforeAll(async () => {
  server = await startServer();
});
beforeEach(async () => {
  server.allowed = true;
  await server.pg.exec('truncate players cascade');
});
afterAll(() => server.pg.close());

const as = (key: string) => ({ headers: { authorization: `Bearer ${key}` } });
const board = async (key: string | null, period: Period = 'all', difficulty = 'normal') =>
  (await (await server.fetch(`/api/leaderboard?difficulty=${difficulty}&period=${period}`, key ? as(key) : {})).json()) as Entry[];

describe('players', () => {
  it('are created once, however often the game asks', async () => {
    const key = newKey();
    await Promise.all([1, 2, 3].map(() => server.sync(key, { create: true })));
    expect(await server.count('players')).toBe(1);
  });

  it('are stored without their key', async () => {
    const key = await server.player({ nickname: 'Redwan', runs: [aRun()] });
    const everything = JSON.stringify([(await server.pg.query('select * from players')).rows, (await server.pg.query('select * from runs')).rows]);
    expect(everything).toContain('Redwan');
    expect(everything).not.toContain(key);
  });

  it('are not known without the right key', async () => {
    await server.player();
    expect((await server.sync(newKey())).status).toBe(401);
    expect((await server.sync('short')).status).toBe(401);
    expect((await server.fetch('/api/sync', { method: 'POST', body: '{}' })).status).toBe(401);
    expect((await server.fetch('/api/player', { method: 'DELETE' })).status).toBe(401);
    expect(await server.count('players')).toBe(1);
  });

  it('choose a nickname, and keep the old one when the new one is not allowed', async () => {
    const key = await server.player({ nickname: ' Red  wan ' });
    expect(await readSync(await server.sync(key))).toMatchObject({ nickname: 'Red wan', nicknameRefused: false });
    expect(await readSync(await server.sync(key, { nickname: 'sh1thead' }))).toMatchObject({ nickname: 'Red wan', nicknameRefused: true });
  });

  it('can remove everything about themselves, and nothing about others', async () => {
    const [me, other] = [await server.player({ nickname: 'Me again', settings: { chosen: { fov: 80 }, at: 5 }, runs: [aRun(), aRun()] }), await server.player({ runs: [aRun()], settings: { chosen: { fov: 70 }, at: 5 } })];
    for (let i = 0; i < 2; i++) expect((await server.fetch('/api/player', { method: 'DELETE', ...as(me) })).status).toBe(204);
    expect([await server.count('players'), await server.count('runs'), await server.count('settings')]).toEqual([1, 1, 1]);
    expect((await server.sync(me)).status).toBe(401);
    expect((await server.sync(other)).status).toBe(200);
  });

  it('take their runs along when they join another player', async () => {
    const old = await server.player({ nickname: 'Old name', runs: [aRun({ score: 9500 })] });
    const key = await server.player({ nickname: 'New name', runs: [aRun({ score: 8000 })] });
    for (let i = 0; i < 2; i++) expect(await readSync(await server.sync(key, { joining: old }))).toMatchObject({ nickname: 'New name', bests: { normal: 9500 } });
    expect([await server.count('players'), await server.count('runs')]).toEqual([1, 2]);
    // Joining yourself must not remove you.
    expect((await server.sync(key, { joining: key })).status).toBe(200);
    expect(await server.count('runs')).toBe(2);
  });
});

describe('runs', () => {
  it('are stored once, however often they are sent', async () => {
    const run = aRun();
    const key = await server.player({ runs: [run, run] });
    await Promise.all([1, 2, 3].map(() => server.sync(key, { runs: [run] })));
    expect(await server.count('runs')).toBe(1);
    const other = await server.player({ runs: [run] });
    expect((await readSync(await server.sync(other))).bests).toEqual({});
  });

  it('keep what the results screen shows', async () => {
    const run = aRun({ playedAt: Date.UTC(2026, 11, 1, 12) });
    await server.player({ runs: [run] });
    const [saved] = (await server.pg.query('select * from runs')).rows as Record<string, unknown>[];
    expect(saved).toMatchObject({ id: run.id, score: 9000, kills: 30, best_combo: 60, tier: 2, duration: 120, difficulty: 'normal', missed: { q: 3, z: 1 }, version: '0.9.0', played_at: new Date(run.playedAt) });
    expect(saved!.wpm).toBeCloseTo(240 / 5 / (100 / 60), 3);
    expect(saved!.accuracy).toBeCloseTo(240 / 252, 4);
  });

  it('are refused when they are impossible, and the others still count', async () => {
    const fake = aRun({ score: 5_000_000 });
    const good = aRun();
    const reply = await readSync(await server.sync(newKey(), { create: true, runs: [fake, good, { hello: 1 } as never, null as never] }));
    expect(reply.refused).toEqual({ [fake.id]: 'score too high', 2: 'damaged', 3: 'damaged' });
    expect(reply.bests).toEqual({ normal: 9000 });
    expect(await server.count('runs')).toBe(1);
  });

  it('get a sensible date when a clock is wrong', async () => {
    await server.player({ runs: [aRun({ playedAt: Date.now() + 1e10 }), aRun({ playedAt: 0 })] });
    const { rows } = await server.pg.query<{ ok: boolean }>(`select played_at between now() - interval '1 minute' and now() as ok from runs`);
    expect(rows).toEqual([{ ok: true }, { ok: true }]);
  });

  it('are limited for each player and day', async () => {
    const key = await server.player();
    const batch = () => Array.from({ length: BATCH }, () => aRun());
    for (let sent = 0; sent < RUNS_PER_DAY; sent += BATCH) expect((await server.sync(key, { runs: batch() })).status).toBe(200);
    expect((await server.sync(key, { runs: [aRun()] })).status).toBe(429);
    expect(await server.count('runs')).toBe(RUNS_PER_DAY);
    // Somebody else can still send theirs, and so can you tomorrow.
    expect((await server.sync(await server.player(), { runs: [aRun()] })).status).toBe(200);
    await server.pg.exec(`update runs set received_at = now() - interval '25 hours'`);
    expect((await server.sync(key, { runs: [aRun()] })).status).toBe(200);
  });
});

describe('settings', () => {
  it('the newest change wins, whichever arrives last', async () => {
    const key = await server.player({ settings: { chosen: { fov: 80 }, at: 2000 } });
    const reply = await readSync(await server.sync(key, { settings: { chosen: { fov: 60 }, at: 1000 } }));
    expect(reply.settings).toEqual({ chosen: { fov: 80 }, at: 2000 });
    expect((await readSync(await server.sync(key, { settings: { chosen: { fov: 90 }, at: 3000 } }))).settings).toEqual({ chosen: { fov: 90 }, at: 3000 });
  });

  it('are ignored when they are none', async () => {
    const key = await server.player();
    for (const settings of ['x', { chosen: [], at: 1 }, { chosen: { a: { b: 1 } }, at: 1 }, { chosen: { a: 'x'.repeat(3000) }, at: 1 }, { chosen: {}, at: 'now' }]) {
      expect((await readSync(await server.sync(key, { settings: settings as never }))).settings).toBeNull();
    }
  });
});

describe('leaderboards', () => {
  it('show the best run of each player, the best player first', async () => {
    const me = await server.player({ nickname: 'Redwan', runs: [aRun({ score: 5000 }), aRun({ score: 8000 }), aRun({ score: 6000 })] });
    await server.player({ nickname: 'Better', runs: [aRun({ score: 9000 })] });
    await server.player({ nickname: 'Elsewhere', runs: [aRun({ score: 9000, difficulty: 'hard' })] });
    expect((await board(me)).map(({ place, nickname, score, you }) => [place, nickname, score, you])).toEqual([[1, 'Better', 9000, false], [2, 'Redwan', 8000, true]]);
    expect((await board(null)).map(({ you }) => you)).toEqual([false, false]);
    expect((await board(me, 'all', 'hard')).map(({ nickname }) => nickname)).toEqual(['Elsewhere']);
    expect(await board(me, 'all', 'easy')).toEqual([]);
  });

  it('only show you without a nickname to yourself', async () => {
    const me = await server.player({ runs: [aRun()] });
    expect(await board(me)).toMatchObject([{ place: 1, nickname: null, you: true }]);
    expect(await board(null)).toEqual([]);
    expect(await board(await server.player())).toEqual([]);
  });

  it('begin again every Monday', async () => {
    const [{ monday }] = (await server.pg.query<{ monday: Date }>(`select date_trunc('week', now(), 'UTC') as monday`)).rows as [{ monday: Date }];
    expect(monday.getUTCDay()).toBe(1);
    await server.player({ nickname: 'Last week', runs: [aRun({ score: 9900, playedAt: monday.getTime() - 60_000 })] });
    const me = await server.player({ nickname: 'This week', runs: [aRun({ score: 9950, playedAt: monday.getTime() - 60_000 }), aRun({ score: 4000, playedAt: monday.getTime() })] });
    expect((await board(me, 'week')).map(({ nickname, score }) => [nickname, score])).toEqual([['This week', 4000]]);
    expect((await board(me)).map(({ score }) => score)).toEqual([9950, 9900]);
  });

  it(`stop after ${PLACES} places, but always show yours`, async () => {
    await server.pg.exec(`
      insert into players (nickname, key_hash) select 'Player ' || i, i::text from generate_series(1, 150) as i;
      insert into runs (id, player_id, difficulty, score, kills, wpm, accuracy, best_combo, tier, duration, version, played_at)
        select gen_random_uuid(), id, 'normal', 1000 + 10 * key_hash::int, 1, 1, 1, 1, 1, 1, 'x', now() from players;`);
    const me = await server.player({ nickname: 'Beginner', runs: [aRun({ score: 500 })] });
    const entries = await board(me);
    expect(entries.length).toBe(PLACES + 1);
    expect(entries.slice(0, PLACES).map(({ place }) => place)).toEqual(Array.from({ length: PLACES }, (_, i) => i + 1));
    expect(entries.at(-1)).toMatchObject({ place: 151, nickname: 'Beginner', you: true });
    expect((await board(null)).length).toBe(PLACES);
  });

  it('answer only sensible questions', async () => {
    expect((await server.fetch('/api/leaderboard?difficulty=normal&period=year')).status).toBe(400);
    expect((await server.fetch(`/api/leaderboard?difficulty=normal'--&period=all`)).status).toBe(400);
  });
});

describe('misuse', () => {
  it('is turned away', async () => {
    const key = await server.player();
    const send = (body: string) => server.fetch('/api/sync', { method: 'POST', ...as(key), body });
    expect((await send('{')).status).toBe(400);
    expect((await send('null')).status).toBe(400);
    expect((await send(JSON.stringify({ runs: 'all' }))).status).toBe(400);
    expect((await send(JSON.stringify({ runs: Array.from({ length: BATCH + 1 }, () => aRun()) }))).status).toBe(400);
    expect((await send(JSON.stringify({ x: 'x'.repeat(70_000) }))).status).toBe(413);
    expect((await server.fetch('/api/secrets')).status).toBe(404);
    expect((await server.fetch('/api/hello')).status).toBe(204);
    server.allowed = false;
    expect((await server.sync(key)).status).toBe(429);
  });

  it('text that looks like a command stays text', async () => {
    const key = await server.player({ nickname: 'Bobby Tables' });
    await server.sync(key, { settings: { chosen: { fov: `'); drop table runs; --` }, at: 1 } });
    expect((await readSync(await server.sync(key))).settings!.chosen).toEqual({ fov: `'); drop table runs; --` });
    expect(await server.count('runs')).toBe(0);
  });

  it('never tells what went wrong inside', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await server.pg.exec('alter table players rename to gone');
    const answer = await server.sync(newKey());
    await server.pg.exec('alter table gone rename to players');
    expect([answer.status, await answer.json()]).toEqual([500, { error: 'Something went wrong' }]);
    expect(quiet).toHaveBeenCalledOnce();
    quiet.mockRestore();
  });
});
