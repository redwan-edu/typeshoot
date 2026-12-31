import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RUNS_PER_DAY, mondayOf } from '../server/api';
import { BATCH, PLACES, type Entry, type Period } from '../src/data/protocol';
import { aRun, readSync, startServer, type TestServer } from './server';

vi.setConfig({ testTimeout: 20_000, hookTimeout: 60_000 });

let server: TestServer;
beforeAll(async () => {
  server = await startServer();
});
beforeEach(() => server.reset());
afterAll(() => server.dispose());

const board = async (user: string | null, period: Period = 'all', difficulty = 'normal') =>
  (await (await server.as(user)(`/api/leaderboard?difficulty=${difficulty}&period=${period}`)).json()) as Entry[];

describe('players', () => {
  it('are created once for each account, however often the game asks', async () => {
    const user = server.account();
    await Promise.all([1, 2, 3].map(() => server.sync(user)));
    expect(await server.count('players')).toBe(1);
  });

  it('need an account', async () => {
    const user = server.account();
    expect((await readSync(await server.sync(user))).user).toEqual({ id: user });
    for (const nobody of [null, 'user_unknown']) {
      expect((await server.sync(nobody, { runs: [aRun()] })).status).toBe(401);
      expect((await server.as(nobody)('/api/player', { method: 'DELETE' })).status).toBe(401);
    }
    expect([await server.count('players'), await server.count('runs')]).toEqual([1, 0]);
  });

  it('get nothing that was meant for somebody else', async () => {
    const [me, other] = [await server.player(), await server.player()];
    expect((await server.sync(me, { player: other, runs: [aRun()] })).status).toBe(409);
    expect((await server.sync(me, { player: me, runs: [aRun()] })).status).toBe(200);
    expect(await server.count('runs')).toBe(1);
  });

  it('never see the account of others', async () => {
    const user = server.account();
    await server.sync(user, { nickname: 'Redwan', runs: [aRun()] });
    expect(JSON.stringify(await board(null))).toContain('Redwan');
    expect(JSON.stringify([await board(null), await board(user), await board(await server.player())])).not.toContain(user);
  });

  it('choose a nickname, and keep the old one when the new one is not allowed', async () => {
    const key = await server.player({ nickname: ' Red  wan ' });
    expect(await readSync(await server.sync(key))).toMatchObject({ nickname: 'Red wan', nicknameRefused: false });
    expect(await readSync(await server.sync(key, { nickname: 'sh1thead' }))).toMatchObject({ nickname: 'Red wan', nicknameRefused: true });
  });

  it('can remove everything about themselves, and nothing about others', async () => {
    const [me, other] = [server.account(), server.account()];
    for (const user of [me, other]) await server.sync(user, { nickname: 'Somebody', settings: { chosen: { fov: 80 }, at: 5 }, runs: [aRun()] });
    expect((await server.as(me)('/api/player', { method: 'DELETE' })).status).toBe(200);
    expect([...server.accounts]).toEqual([other]);
    expect(await Promise.all(['players', 'runs', 'bests', 'settings'].map(server.count))).toEqual([1, 1, 2, 1]);
    expect((await server.sync(me)).status).toBe(401);
    expect((await server.sync(other)).status).toBe(200);
  });

  it('leave nothing behind when another computer still sends something', async () => {
    const me = await server.player({ runs: [aRun()] });
    server.meanwhile = async () => void (await server.sync(me, { runs: [aRun()] }));
    // Its proof stays good for a moment after the account is gone.
    server.proofs.add(me);
    expect((await server.as(me)('/api/player', { method: 'DELETE' })).status).toBe(200);
    expect((await server.sync(me, { runs: [aRun()] })).status).toBe(401);
    expect(await Promise.all(['players', 'runs', 'bests'].map(server.count))).toEqual([0, 0, 0]);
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
    const [saved] = await server.sql('select * from runs');
    expect(saved).toMatchObject({ id: run.id, score: 9000, kills: 30, best_combo: 60, tier: 3, duration: 120, difficulty: 'normal', missed: '{"q":3,"z":1}', version: '0.9.0', played_at: run.playedAt });
    expect(saved!.wpm).toBeCloseTo(240 / 5 / (100 / 60), 3);
    expect(saved!.accuracy).toBeCloseTo(240 / 252, 4);
  });

  it('count only the letters that were right at the first try, as the results screen does', async () => {
    await server.player({ runs: [aRun({ clean: 200 })] });
    const [saved] = await server.sql('select wpm, accuracy from runs');
    expect(saved!.wpm).toBeCloseTo(200 / 5 / (100 / 60), 3);
    expect(saved!.accuracy).toBeCloseTo(240 / 252, 4);
  });

  it('are refused when they are impossible, and the others still count', async () => {
    const fake = aRun({ score: 5_000_000 });
    const good = aRun();
    const reply = await readSync(await server.sync(server.account(), { runs: [fake, good, { hello: 1 } as never, null as never] }));
    expect(reply.refused).toEqual({ [fake.id]: 'score too high', 2: 'damaged', 3: 'damaged' });
    expect(reply.bests).toEqual({ normal: 9000 });
    expect(await server.count('runs')).toBe(1);
  });

  it('get a sensible date when a clock is wrong', async () => {
    await server.player({ runs: [aRun({ playedAt: Date.now() + 1e10 }), aRun({ playedAt: 0 })] });
    for (const { played_at } of await server.sql<{ played_at: number }>('select played_at from runs')) expect(Math.abs(Date.now() - played_at)).toBeLessThan(60_000);
    expect(await server.count('runs')).toBe(2);
  });

  it('are limited for each player and day', async () => {
    const key = await server.player();
    const batch = () => Array.from({ length: BATCH }, () => aRun());
    for (let sent = 0; sent < RUNS_PER_DAY; sent += BATCH) expect((await server.sync(key, { runs: batch() })).status).toBe(200);
    expect((await server.sync(key, { runs: [aRun()] })).status).toBe(429);
    expect(await server.count('runs')).toBe(RUNS_PER_DAY);
    // Somebody else can still send theirs, and so can you tomorrow.
    expect((await server.sync(await server.player(), { runs: [aRun()] })).status).toBe(200);
    await server.sql('update runs set received_at = received_at - ?1', 25 * 3_600_000);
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
    const monday = mondayOf(Date.now());
    expect([new Date(monday).getUTCDay(), monday % 86_400_000, Date.now() - monday < 7 * 86_400_000]).toEqual([1, 0, true]);
    await server.player({ nickname: 'Last week', runs: [aRun({ score: 9900, playedAt: monday - 60_000 })] });
    const me = await server.player({ nickname: 'This week', runs: [aRun({ score: 9950, playedAt: monday - 60_000 }), aRun({ score: 4000, playedAt: monday })] });
    expect((await board(me, 'week')).map(({ nickname, score }) => [nickname, score])).toEqual([['This week', 4000]]);
    expect((await board(me)).map(({ score }) => score)).toEqual([9950, 9900]);
  });

  it('put whoever was first ahead when scores are the same, also when the better run is sent later', async () => {
    const now = Date.now();
    const early = await server.player({ nickname: 'Early', runs: [aRun({ score: 7000, playedAt: now - 1000 })] });
    await server.player({ nickname: 'Late', runs: [aRun({ score: 7000, playedAt: now - 2000 })] });
    expect((await board(null)).map(({ nickname }) => nickname)).toEqual(['Late', 'Early']);
    await server.sync(early, { runs: [aRun({ score: 7000, playedAt: now - 3000 }), aRun({ score: 10, playedAt: now - 9000 })] });
    expect((await board(null)).map(({ nickname }) => nickname)).toEqual(['Early', 'Late']);
  });

  it(`stop after ${PLACES} places, but always show yours`, async () => {
    const many = 'with recursive i (n) as (select 1 union all select n + 1 from i where n < 150)';
    await server.sql(`${many} insert into players (user_id, nickname, created_at) select 'other_' || n, 'Player ' || n, 0 from i`);
    await server.sql(`insert into runs select 'run_' || id, id, 'normal', 1000 + 10 * substr(nickname, 8), 1, 1, 1, 1, 1, 1, '{}', 'x', 0, 0 from players`);
    await server.sql('insert into bests select player_id, difficulty, 0, id, score, played_at from runs');
    const me = await server.player({ nickname: 'Beginner', runs: [aRun({ score: 500 })] });
    const entries = await board(me);
    expect(entries.length).toBe(PLACES + 1);
    expect(entries.slice(0, PLACES).map(({ place }) => place)).toEqual(Array.from({ length: PLACES }, (_, i) => i + 1));
    expect(entries.at(-1)).toMatchObject({ place: 151, nickname: 'Beginner', you: true });
    expect((await board(null)).length).toBe(PLACES);
    // Without a nickname you are only there for yourself, and nobody moves down because of you.
    await server.player({ runs: [aRun({ score: 400 }), aRun({ score: 9000, difficulty: 'hard' })] });
    expect((await board(await server.player({ nickname: 'Last', runs: [aRun({ score: 300 })] }))).at(-1)).toMatchObject({ place: 152, you: true });
  });

  it('answer only sensible questions', async () => {
    expect((await server.fetch('/api/leaderboard?difficulty=normal&period=year')).status).toBe(400);
    expect((await server.fetch(`/api/leaderboard?difficulty=normal'--&period=all`)).status).toBe(400);
  });
});

describe('misuse', () => {
  it('is turned away', async () => {
    const key = await server.player();
    const send = (body: string) => server.as(key)('/api/sync', { method: 'POST', body });
    expect((await send('{')).status).toBe(400);
    expect((await send('null')).status).toBe(400);
    expect((await send(JSON.stringify({ runs: 'all' }))).status).toBe(400);
    expect((await send(JSON.stringify({ runs: Array.from({ length: BATCH + 1 }, () => aRun()) }))).status).toBe(400);
    expect((await send(JSON.stringify({ x: 'x'.repeat(70_000) }))).status).toBe(413);
    expect((await server.fetch('/api/secrets')).status).toBe(404);
    server.allowed = false;
    expect((await server.sync(key)).status).toBe(429);
  });

  it('from another website is turned away, even with your proof', async () => {
    const me = server.as(await server.player());
    for (const [address, method] of [['/api/sync', 'POST'], ['/api/player', 'DELETE']] as const) {
      expect((await me(address, { method, headers: { origin: 'https://elsewhere.example' }, ...(method === 'POST' && { body: '{}' }) })).status, address).toBe(403);
    }
    expect([await server.count('players'), server.accounts.size]).toEqual([1, 1]);
  });

  it('text that looks like a command stays text', async () => {
    const key = await server.player({ nickname: 'Bobby Tables' });
    await server.sync(key, { settings: { chosen: { fov: `'); drop table runs; --` }, at: 1 } });
    expect((await readSync(await server.sync(key))).settings!.chosen).toEqual({ fov: `'); drop table runs; --` });
    expect(await server.count('runs')).toBe(0);
  });

  it('never tells what went wrong inside', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await server.sql('alter table players rename to gone');
    const answer = await server.sync(server.account());
    await server.sql('alter table gone rename to players');
    expect([answer.status, await answer.json()]).toEqual([500, { error: 'Something went wrong' }]);
    expect(quiet).toHaveBeenCalledOnce();
    quiet.mockRestore();
  });
});
