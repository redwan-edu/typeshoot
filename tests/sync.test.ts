import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bests, Run } from '../src/data/protocol';
import { talkTo } from '../src/data/server';
import { MemoryStorage } from '../src/data/storage';
import { Sync } from '../src/data/sync';
import { leave } from '../src/ui/parts';
import { saveNickname } from '../src/ui/playerScreen';
import { aRun, startServer, type TestServer } from './server';

vi.setConfig({ testTimeout: 20_000, hookTimeout: 60_000 });

let server: TestServer;
const open: Sync[] = [];
beforeAll(async () => {
  server = await startServer();
});
beforeEach(() => server.reset());
afterEach(() => {
  vi.useRealTimers();
  for (const sync of open.splice(0)) sync.hold(true);
});
afterAll(() => server.dispose());

/** A browser with the game in it. `storage` is what was left there by an earlier visit. */
function browser(storage = new MemoryStorage()) {
  const at = {
    storage,
    settings: { fov: 75 } as Record<string, unknown>,
    bests: {} as Bests,
    /** 'lost': the server hears you, but its answer never arrives. */
    line: 'open' as 'open' | 'cut' | 'lost' | 'broken',
    asked: [] as string[],
    /** Runs while the server is answering. */
    meanwhile: () => {},
    /** Who Clerk says is signed in. */
    user: null as string | null,
    sync: null! as Sync,
    play: async (changes: Partial<Run> = {}) => {
      const run = aRun(changes);
      await at.sync.add(run);
      return run;
    },
    /** Waits until everything that was started is done. */
    settle: () => at.sync.sync(),
    unsent: async () => (await storage.waiting()).length,
  };
  at.sync = new Sync({
    storage,
    ask: talkTo(async (address, options) => {
      at.asked.push(`${options.method} ${address}`);
      if (at.line === 'cut') throw new TypeError('Failed to fetch');
      if (at.line === 'broken') return new Response('oops', { status: 502 });
      const answer = await server.fetch(address, options);
      at.meanwhile();
      if (at.line === 'lost') throw new TypeError('Failed to fetch');
      return answer;
    }, async () => at.user),
    signOut: async () => {
      if (at.line === 'cut') throw new TypeError('Failed to fetch');
      at.user = null;
    },
    readSettings: () => at.settings,
    applySettings: (chosen) => (at.settings = chosen),
    mergeBests: (bests) => {
      for (const [level, points] of Object.entries(bests) as [keyof Bests, number][]) at.bests[level] = Math.max(at.bests[level] ?? 0, points);
    },
    clearBests: () => (at.bests = {}),
  });
  open.push(at.sync);
  return at;
}

/** `user` is signed in there. Without one, a new account is made. */
async function started(storage?: MemoryStorage, user?: string | null) {
  const at = browser(storage);
  await at.sync.start();
  if (user !== null && !at.sync.account) {
    at.user = user ?? (server.account());
    await at.sync.arrive();
    await at.settle();
    at.asked = [];
  } else at.user = at.sync.account?.id ?? null;
  return at;
}
/** The page is opened again in the same browser. */
async function reopened(earlier: Awaited<ReturnType<typeof started>>, line: 'open' | 'cut' = 'open') {
  const at = browser(earlier.storage);
  Object.assign(at, { user: earlier.user, line });
  await at.sync.start();
  return at;
}

describe('a run', () => {
  it('reaches the server by itself', async () => {
    const at = await started();
    await at.play({ score: 9100 });
    expect(at.sync.status).toBe('waiting');
    await at.settle();
    expect([at.sync.status, await server.count('runs'), await at.unsent(), at.bests]).toEqual(['synced', 1, 0, { normal: 9100 }]);
  });

  it('played offline appears online after reconnecting, exactly once', async () => {
    const at = await started();
    at.line = 'cut';
    await at.play();
    await at.settle();
    expect([at.sync.status, at.sync.waiting, await server.count('runs')]).toEqual(['offline', 1, 0]);
    // The page is closed, and opened again with the internet back.
    const again = await reopened(at);
    expect([again.sync.status, await server.count('runs'), await again.unsent()]).toEqual(['synced', 1, 0]);
    await again.settle();
    expect(await server.count('runs')).toBe(1);
  });

  it('is stored once even if the answer of the server gets lost', async () => {
    const at = await started();
    at.line = 'lost';
    await at.play();
    for (let i = 0; i < 3; i++) await at.settle();
    expect([at.sync.status, await server.count('runs'), await server.count('players'), await at.unsent()]).toEqual(['offline', 1, 1, 1]);
    at.line = 'open';
    await at.settle();
    expect([at.sync.status, await server.count('runs'), await server.count('players'), await at.unsent()]).toEqual(['synced', 1, 1, 0]);
  });

  it('is sent again by itself, with longer and longer pauses', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const at = await started();
    at.line = 'broken';
    await at.play();
    await at.settle();
    const pauses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const before = at.asked.length;
      let seconds = 0;
      while (at.asked.length === before && seconds < 1000) {
        await vi.advanceTimersByTimeAsync(1000);
        seconds++;
        // The request itself doesn't run on the clock of this test.
        await new Promise((done) => setImmediate(done));
      }
      await new Promise((done) => setImmediate(done));
      pauses.push(seconds);
    }
    // Two attempts have already failed.
    const usual = [20, 40, 80, 160, 300, 300, 300];
    pauses.forEach((pause, i) => {
      expect(pause).toBeGreaterThanOrEqual(usual[i]! * 0.8 - 1);
      expect(pause).toBeLessThanOrEqual(usual[i]! * 1.2 + 2);
    });
    expect(await server.count('runs')).toBe(0);
    at.line = 'open';
    await vi.advanceTimersByTimeAsync(400_000);
    vi.useRealTimers();
    await vi.waitFor(async () => expect([at.sync.status, await server.count('runs')]).toEqual(['synced', 1]), 5000);
  });

  it('waits while you play', async () => {
    const at = await started();
    at.line = 'cut';
    await at.play();
    await at.settle();
    at.sync.hold(true);
    at.line = 'open';
    const before = at.asked.length;
    await at.sync.sync(true);
    at.sync.settingsChanged();
    await at.settle();
    expect(at.asked.length).toBe(before);
    at.sync.hold(false);
    await at.settle();
    expect([at.sync.status, await server.count('runs'), await server.count('settings')]).toEqual(['synced', 1, 1]);
  });

  it('that the server does not believe is not sent again', async () => {
    const at = await started();
    await at.play({ score: 9_000_000 });
    await at.settle();
    expect([at.sync.status, await server.count('runs'), await at.unsent(), at.bests]).toEqual(['synced', 0, 0, {}]);
  });

  it('is one of many after a long time offline', async () => {
    const at = await started();
    at.line = 'cut';
    for (let i = 0; i < 60; i++) await at.storage.add(aRun());
    at.line = 'open';
    await at.settle();
    expect([at.sync.status, await server.count('runs'), await at.unsent()]).toEqual(['synced', 60, 0]);
  });

  it('waits when the server wants a break', async () => {
    const at = await started();
    server.allowed = false;
    await at.play();
    await at.settle();
    expect([at.sync.status, await at.unsent()]).toEqual(['waiting', 1]);
  });
});

describe('without an account', () => {
  it('everything stays in this browser, and nothing is sent', async () => {
    const at = await started(undefined, null);
    await at.play({ score: 9100 });
    at.sync.settingsChanged();
    await at.sync.sync(true);
    expect([at.asked, at.sync.account, at.sync.tag, at.sync.runs, at.sync.status === 'offline']).toEqual([[], null, '', 1, false]);
    expect(await at.sync.setNickname('Redwan')).toBe('out');
  });

  it('leaderboards can be read all the same', async () => {
    await server.player({ nickname: 'Redwan', runs: [aRun()] });
    expect(await (await started(undefined, null)).sync.leaderboard('normal', 'all')).toMatchObject([{ nickname: 'Redwan', you: false }]);
  });
});

describe('signing in', () => {
  it('brings the runs of this browser along, however many', async () => {
    const at = browser();
    await at.sync.start();
    for (let i = 0; i < 60; i++) await at.storage.add(aRun());
    at.user = server.account();
    expect(await at.sync.arrive()).toBe(true);
    await vi.waitFor(async () => expect([await server.count('runs'), await at.unsent(), at.sync.status]).toEqual([60, 0, 'synced']));
    expect(at.sync.account).toMatchObject({ id: at.user });
    expect(at.sync.tag).toMatch(/^[0-9A-Z]{3}-[0-9A-Z]{3}$/);
  });

  it('brings your progress to a different browser', async () => {
    const home = await started();
    home.settings = { fov: 88 };
    home.sync.settingsChanged();
    await home.sync.setNickname('Redwan');
    await home.play({ score: 9100 });
    await home.play({ score: 9000, difficulty: 'hard' });
    await home.settle();
    const away = await started(undefined, home.user);
    expect([away.sync.nickname, away.bests, away.settings, away.sync.tag, away.sync.status]).toEqual(['Redwan', { normal: 9100, hard: 9000 }, { fov: 88 }, home.sync.tag, 'synced']);
    // Both go on as the same player.
    await away.play({ score: 9200 });
    await away.settle();
    await home.sync.sync(true);
    expect([home.bests, await server.count('players')]).toEqual([{ normal: 9200, hard: 9000 }, 1]);
  });

  it('that the server doesn’t know about changes nothing', async () => {
    const at = await started(undefined, null);
    await at.play();
    expect(await at.sync.arrive()).toBe(false);
    at.line = 'cut';
    expect(await at.sync.arrive()).toBe(false);
    expect([at.sync.account, await at.unsent()]).toEqual([null, 1]);
  });

  it('lasts when the page is closed', async () => {
    const at = await started();
    await at.sync.setNickname('Redwan');
    // Even if the server can't be reached at that moment.
    const again = await reopened(at, 'cut');
    expect([again.sync.account?.id, again.sync.nickname, again.sync.status]).toEqual([at.user, 'Redwan', 'offline']);
  });
});

describe('signing out', () => {
  it('sends what is waiting first, and leaves nothing of you behind', async () => {
    const at = await started();
    await at.sync.setNickname('Redwan');
    at.line = 'cut';
    await at.play();
    await at.settle();
    expect(await at.sync.leave()).toBe('offline');
    expect(at.sync.nickname).toBe('Redwan');
    at.line = 'open';
    expect(await at.sync.leave()).toBe('done');
    expect([await server.count('runs'), at.sync.account, at.sync.nickname, at.bests, await at.unsent(), at.user]).toEqual([1, null, null, {}, 0, null]);
    // Somebody else at the same computer.
    at.user = server.account();
    await at.sync.arrive();
    await at.settle();
    expect([at.sync.nickname, at.bests, await server.count('runs')]).toEqual([null, {}, 1]);
  });

  it('from another computer is noticed, and your runs wait for you', async () => {
    const at = await started();
    const user = at.user;
    at.user = null;
    await at.play();
    await at.settle();
    expect([at.sync.account, await at.unsent(), await server.count('runs'), at.sync.status === 'offline']).toEqual([null, 1, 0, false]);
    at.user = user;
    await at.sync.arrive();
    await at.settle();
    expect([await at.unsent(), await server.count('runs')]).toEqual([0, 1]);
  });

  it('and in as somebody else in another tab never mixes the two', async () => {
    const at = await started();
    at.user = server.account();
    await at.play();
    await at.settle();
    expect([at.sync.account, await server.count('runs')]).toEqual([null, 0]);
  });
});

describe('settings', () => {
  it('that changed last win on both computers', async () => {
    const home = await started();
    const away = await started(undefined, home.user);
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_800_000_000_000 - 9e10);
    home.settings = { fov: 61 };
    home.sync.settingsChanged();
    now.mockReturnValue(1_800_000_000_000 - 8e10);
    away.settings = { fov: 89 };
    away.sync.settingsChanged();
    now.mockRestore();
    // The older change arrives last.
    await away.settle();
    await home.settle();
    expect([home.settings, away.settings, home.sync.status]).toEqual([{ fov: 89 }, { fov: 89 }, 'synced']);
  });

  it('changed while the server answers are not overwritten', async () => {
    const at = await started();
    at.settings = { fov: 61 };
    at.sync.settingsChanged();
    at.meanwhile = () => {
      at.meanwhile = () => {};
      at.settings = { fov: 62 };
      vi.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 5);
      at.sync.settingsChanged();
    };
    await at.settle();
    await new Promise((done) => setTimeout(done, 20));
    await at.settle();
    const rows = await server.sql('select chosen from settings');
    expect([at.settings, rows, at.sync.status]).toEqual([{ fov: 62 }, [{ chosen: '{"fov":62}' }], 'synced']);
  });

  it('from before you had an account are sent too', async () => {
    const at = browser();
    await at.sync.start(true);
    at.user = server.account();
    await at.sync.arrive();
    expect(await server.count('settings')).toBe(1);
  });
});

describe('a nickname', () => {
  it('is saved, refused or kept for later', async () => {
    const at = await started();
    expect(await at.sync.setNickname('ab')).toBe('unusable');
    expect(await at.sync.setNickname(' Redwan ')).toBe('saved');
    expect(await at.sync.setNickname('sh1thead')).toBe('refused');
    expect(at.sync.nickname).toBe('Redwan');
    at.line = 'cut';
    expect(await at.sync.setNickname('Red')).toBe('later');
    expect(at.sync.status).toBe('offline');
    at.line = 'open';
    await at.settle();
    expect([at.sync.nickname, at.sync.status]).toEqual(['Red', 'synced']);
    expect(await server.sql('select nickname from players')).toEqual([{ nickname: 'Red' }]);
  });
});

describe('leaving your player with a nickname that is only written', () => {
  /** The page as far as leaving it goes, with somebody who presses Done. */
  async function done(at: Awaited<ReturnType<typeof started>>, written: string) {
    const field = { value: written, focus: vi.fn() };
    const told: string[] = [];
    let open = true;
    await leave({ body: null!, isOpen: () => open, keep: () => saveNickname(at.sync, field, (text) => told.push(text)) }, () => (open = false));
    return { open, told, written: field.value, chosenAgain: field.focus.mock.calls.length > 0 };
  }

  it('saves it: it is there after a reload, and on the leaderboard with the score from before', async () => {
    const at = await started();
    await at.play({ score: 8175 });
    await at.settle();
    expect(await done(at, ' Redwan ')).toMatchObject({ open: false, written: 'Redwan' });
    const again = await reopened(at);
    expect(again.sync.nickname).toBe('Redwan');
    expect(await (await started(undefined, null)).sync.leaderboard('normal', 'week')).toMatchObject([{ nickname: 'Redwan', score: 8175 }]);
  });

  it.each(['ab', 'sh1thead'])('stays and says why if %s can’t be used', async (name) => {
    const at = await started();
    expect(await done(at, name)).toMatchObject({ open: true, told: [expect.stringMatching(/letters|another/)], chosenAgain: true });
  });

  it('closes without a word if nothing is written, and offline as well', async () => {
    const at = await started();
    expect(await done(at, '  ')).toMatchObject({ open: false, told: [] });
    at.line = 'cut';
    expect(await done(at, 'Redwan')).toMatchObject({ open: false });
    at.line = 'open';
    await at.settle();
    expect(await server.sql('select nickname from players')).toEqual([{ nickname: 'Redwan' }]);
  });

  it('does not wait for a server that never answers', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const close = vi.fn();
    const leaving = leave({ body: null!, isOpen: () => true, keep: () => new Promise(() => {}) }, close);
    await vi.advanceTimersByTimeAsync(5000);
    await leaving;
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('deleting your account', () => {
  it('removes it online and here', async () => {
    const at = await started();
    await at.sync.setNickname('Redwan');
    await at.play();
    await at.settle();
    expect(await at.sync.forget()).toBe('done');
    expect(await Promise.all(['players', 'runs', 'bests', 'settings'].map(server.count))).toEqual([0, 0, 0, 0]);
    expect(server.accounts.size).toBe(0);
    expect([at.sync.account, at.sync.nickname, at.bests, await at.unsent(), at.sync.tag, at.user]).toEqual([null, null, {}, 0, '', null]);
    await at.sync.sync(true);
    expect(await server.count('players')).toBe(0);
  });

  it('changes nothing without the internet', async () => {
    const at = await started();
    await at.sync.setNickname('Redwan');
    at.line = 'cut';
    expect(await at.sync.forget()).toBe('offline');
    expect([at.sync.nickname, await server.count('players')]).toEqual(['Redwan', 1]);
  });

  it('is not undone by another browser that was signed in', async () => {
    const home = await started();
    const away = await started(undefined, home.user);
    await home.sync.forget();
    await away.play();
    await away.settle();
    expect([await server.count('players'), away.sync.account, await away.unsent()]).toEqual([0, null, 1]);
  });
});

describe('two tabs', () => {
  it('are signed in and out together', async () => {
    const first = await started();
    const second = await reopened(first);
    await Promise.all([first.play(), second.play()]);
    await Promise.all([first.settle(), second.settle()]);
    expect([await server.count('players'), await server.count('runs')]).toEqual([1, 2]);
    await first.sync.leave();
    second.user = null;
    await second.play();
    await second.settle();
    expect([second.sync.account, await server.count('runs'), await second.unsent()]).toEqual([null, 2, 1]);
  });
});
