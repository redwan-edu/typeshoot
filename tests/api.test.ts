import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RUNS_PER_DAY } from '../server/api';
import { ACCOUNT_PATHS } from '../server/door';
import { BATCH, PLACES, type Entry, type Period } from '../src/data/protocol';
import { aRun, readSync, startServer, type TestServer } from './server';

vi.setConfig({ testTimeout: 20_000, hookTimeout: 60_000 });

let server: TestServer;
beforeAll(async () => {
  server = await startServer();
});
beforeEach(() => server.reset());
afterAll(() => server.pg.close());

const board = async (user: string | null, period: Period = 'all', difficulty = 'normal') =>
  (await (await server.as(user)(`/api/leaderboard?difficulty=${difficulty}&period=${period}`)).json()) as Entry[];

describe('players', () => {
  it('are created once for each account, however often the game asks', async () => {
    const user = await server.account();
    await Promise.all([1, 2, 3].map(() => server.sync(user)));
    expect(await server.count('players')).toBe(1);
  });

  it('need an account', async () => {
    const reply = await readSync(await server.sync(await server.account('me@example.com')));
    expect(reply.user).toMatchObject({ email: 'me@example.com' });
    for (const nobody of [null, crypto.randomUUID()]) {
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

  it('never see an email address of others', async () => {
    const user = await server.account('secret@example.com');
    await server.sync(user, { nickname: 'Redwan', runs: [aRun()] });
    expect(JSON.stringify(await board(null))).toContain('Redwan');
    expect(JSON.stringify([await board(null), await board(user), await board(await server.player())])).not.toContain('secret');
  });

  it('choose a nickname, and keep the old one when the new one is not allowed', async () => {
    const key = await server.player({ nickname: ' Red  wan ' });
    expect(await readSync(await server.sync(key))).toMatchObject({ nickname: 'Red wan', nicknameRefused: false });
    expect(await readSync(await server.sync(key, { nickname: 'sh1thead' }))).toMatchObject({ nickname: 'Red wan', nicknameRefused: true });
  });

  it('can remove everything about themselves, and nothing about others', async () => {
    const [me, other] = [await server.account('me@example.com'), await server.account('not.me@example.com')];
    for (const user of [me, other]) await server.sync(user, { nickname: 'Somebody', settings: { chosen: { fov: 80 }, at: 5 }, runs: [aRun()] });
    await server.pg.exec(`insert into neon_auth.verification values ('sign-in-otp-me@example.com'), ('forget-password-otp-me@example.com'), ('sign-in-otp-not.me@example.com')`);
    const answer = await server.as(me)('/api/player', { method: 'DELETE' });
    expect([answer.status, answer.headers.getSetCookie()]).toEqual([200, ['user=; Max-Age=0']]);
    expect(await Promise.all(['neon_auth."user"', 'neon_auth.verification', 'players', 'runs', 'settings'].map(server.count))).toEqual([1, 1, 1, 1, 1]);
    expect((await server.sync(me)).status).toBe(401);
    expect((await server.sync(other)).status).toBe(200);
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
    expect(saved).toMatchObject({ id: run.id, score: 9000, kills: 30, best_combo: 60, tier: 3, duration: 120, difficulty: 'normal', missed: { q: 3, z: 1 }, version: '0.9.0', played_at: new Date(run.playedAt) });
    expect(saved!.wpm).toBeCloseTo(240 / 5 / (100 / 60), 3);
    expect(saved!.accuracy).toBeCloseTo(240 / 252, 4);
  });

  it('count only the letters that were right at the first try, as the results screen does', async () => {
    await server.player({ runs: [aRun({ clean: 200 })] });
    const [saved] = (await server.pg.query('select wpm, accuracy from runs')).rows as Record<string, unknown>[];
    expect(saved!.wpm).toBeCloseTo(200 / 5 / (100 / 60), 3);
    expect(saved!.accuracy).toBeCloseTo(240 / 252, 4);
  });

  it('are refused when they are impossible, and the others still count', async () => {
    const fake = aRun({ score: 5_000_000 });
    const good = aRun();
    const reply = await readSync(await server.sync(await server.account(), { runs: [fake, good, { hello: 1 } as never, null as never] }));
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
      insert into neon_auth."user" (email) select i || '@example.com' from generate_series(1, 150) as i;
      insert into players (nickname, user_id) select 'Player ' || split_part(email, '@', 1), id from neon_auth."user";
      insert into runs (id, player_id, difficulty, score, kills, wpm, accuracy, best_combo, tier, duration, version, played_at)
        select gen_random_uuid(), id, 'normal', 1000 + 10 * substr(nickname, 8)::int, 1, 1, 1, 1, 1, 1, 'x', now() from players;`);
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
    const send = (body: string) => server.as(key)('/api/sync', { method: 'POST', body });
    expect((await send('{')).status).toBe(400);
    expect((await send('null')).status).toBe(400);
    expect((await send(JSON.stringify({ runs: 'all' }))).status).toBe(400);
    expect((await send(JSON.stringify({ runs: Array.from({ length: BATCH + 1 }, () => aRun()) }))).status).toBe(400);
    expect((await send(JSON.stringify({ x: 'x'.repeat(70_000) }))).status).toBe(413);
    expect((await server.fetch('/api/secrets')).status).toBe(404);
    server.allowed.anything = false;
    expect((await server.sync(key)).status).toBe(429);
  });

  it('from another website is turned away, even with your cookies', async () => {
    const me = server.as(await server.player());
    for (const [address, method] of [['/api/sync', 'POST'], ['/api/player', 'DELETE'], ['/api/human', 'POST'], ['/api/auth/sign-out', 'POST']] as const) {
      expect((await me(address, { method, headers: { origin: 'https://elsewhere.example' }, ...(method === 'POST' && { body: '{}' }) })).status, address).toBe(403);
    }
    expect([await server.count('players'), server.passedOn]).toEqual([1, []]);
  });

  it('of an account is turned away, until Turnstile has seen a person. Nothing else asks for that', async () => {
    const robot = (address: string, options = {}) => server.fetch(address, options, '');
    for (const [path, method] of Object.entries(ACCOUNT_PATHS)) {
      if (method === 'GET' || path === 'sign-out') continue;
      const answer = await robot(`/api/auth/${path}`, { method, body: '{}' });
      expect([answer.status, await answer.json()], path).toEqual([403, { error: 'human' }]);
    }
    expect((await robot('/api/leaderboard?difficulty=normal&period=all')).status).toBe(200);
    expect(server.passedOn).toEqual([]);
    // Whoever is in can always get out.
    expect((await robot('/api/auth/sign-out', { method: 'POST', body: '{}' })).status).toBe(200);
  });

  it('of Neon Auth is limited to what the game needs', async () => {
    const ask = (path: string, method: string, body = '{}') => server.fetch(`/api/auth/${path}`, { method, ...(method === 'POST' && { body }) });
    for (const [path, method] of Object.entries(ACCOUNT_PATHS)) expect((await ask(path, method)).status, path).toBe(200);
    expect(server.passedOn).toEqual(Object.keys(ACCOUNT_PATHS));
    server.passedOn = [];
    for (const path of ['admin/list-users', 'admin/set-role', 'organization/create', 'update-user', 'get-session', 'constructor', 'sign-in/email/', '../admin/list-users', 'sign-in%2Femail']) {
      for (const method of ['GET', 'POST']) expect((await ask(path, method)).status, path).toBe(404);
    }
    expect((await ask('list-accounts', 'POST')).status).toBe(404);
    expect((await ask('sign-in/email', 'POST', JSON.stringify({ x: 'x'.repeat(5000) }))).status).toBe(413);
    server.allowed.account = false;
    expect((await ask('sign-in/email', 'POST')).status).toBe(429);
    expect(server.passedOn).toEqual([]);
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
    const answer = await server.sync(await server.account());
    await server.pg.exec('alter table gone rename to players');
    expect([answer.status, await answer.json()]).toEqual([500, { error: 'Something went wrong' }]);
    expect(quiet).toHaveBeenCalledOnce();
    quiet.mockRestore();
  });
});
