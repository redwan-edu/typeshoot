import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bests, Run } from '../src/data/protocol';
import { MemoryStorage } from '../src/data/storage';
import { Sync } from '../src/data/sync';
import { aRun, startServer, type TestServer } from './server';

vi.setConfig({ testTimeout: 20_000, hookTimeout: 60_000 });

let server: TestServer;
const open: Sync[] = [];
beforeAll(async () => {
  server = await startServer();
});
beforeEach(async () => {
  server.allowed = true;
  await server.pg.exec('truncate players cascade');
});
afterEach(() => {
  vi.useRealTimers();
  for (const sync of open.splice(0)) sync.hold(true);
});
afterAll(() => server.pg.close());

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
    fetch: async (address, options) => {
      at.asked.push(`${options.method} ${address}`);
      if (at.line === 'cut') throw new TypeError('Failed to fetch');
      if (at.line === 'broken') return new Response('oops', { status: 502 });
      const answer = await server.fetch(address, options);
      at.meanwhile();
      if (at.line === 'lost') throw new TypeError('Failed to fetch');
      return answer;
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

async function started(storage?: MemoryStorage) {
  const at = browser(storage);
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
    const at = browser();
    at.line = 'cut';
    await at.sync.start();
    await at.play();
    await at.settle();
    expect([at.sync.status, at.sync.waiting, await server.count('runs')]).toEqual(['offline', 1, 0]);
    // The page is closed, and opened again with the internet back.
    const again = await started(at.storage);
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
    const at = browser();
    at.line = 'cut';
    await at.sync.start();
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

describe('somebody who only looks around', () => {
  it('leaves no trace on the server, but sees whether it is there', async () => {
    const at = await started();
    expect([at.sync.status, await server.count('players'), at.asked]).toEqual(['synced', 0, ['GET /api/hello']]);
    const other = browser();
    other.line = 'cut';
    await other.sync.start();
    expect(other.sync.status).toBe('offline');
    // Nothing is waiting, but only an answer proves that the server is back.
    await other.settle();
    expect(other.sync.status).toBe('offline');
    other.line = 'open';
    await other.settle();
    expect(other.sync.status).toBe('synced');
  });
});

describe('a transfer code', () => {
  it('restores progress in a different browser', async () => {
    const home = await started();
    home.settings = { fov: 88 };
    home.sync.settingsChanged();
    await home.sync.setNickname('Redwan');
    await home.play({ score: 9100 });
    await home.play({ score: 9000, difficulty: 'hard' });
    await home.settle();

    const away = await started();
    expect(await away.sync.restore(home.sync.code.toLowerCase())).toBe('done');
    await away.settle();
    expect([away.sync.nickname, away.bests, away.settings, away.sync.code, away.sync.status]).toEqual(['Redwan', { normal: 9100, hard: 9000 }, { fov: 88 }, home.sync.code, 'synced']);
    // Both go on as the same player.
    await away.play({ score: 9200 });
    await away.settle();
    await home.sync.sync(true);
    expect([home.bests, await server.count('players')]).toEqual([{ normal: 9200, hard: 9000 }, 1]);
  });

  it('brings the runs of this browser along, sent or not', async () => {
    const home = await started();
    await home.sync.setNickname('Redwan');
    const away = await started();
    await away.play();
    await away.settle();
    away.line = 'cut';
    await away.play();
    await away.settle();
    away.line = 'open';
    expect(await away.sync.restore(home.sync.code)).toBe('done');
    await away.settle();
    expect([await server.count('players'), await server.count('runs'), await away.unsent()]).toEqual([1, 2, 0]);
  });

  it('that is wrong changes nothing', async () => {
    const at = await started();
    await at.sync.setNickname('Redwan');
    const { code } = at.sync;
    expect(await at.sync.restore('ABC')).toBe('incomplete');
    expect(await at.sync.restore(code)).toBe('same');
    expect(await at.sync.restore('00000-00000-00000-00000')).toBe('unknown');
    at.line = 'cut';
    expect(await at.sync.restore('00000-00000-00000-00000')).toBe('offline');
    expect([at.sync.code, at.sync.nickname]).toEqual([code, 'Redwan']);
  });

  it('is the same after closing the page', async () => {
    const at = await started();
    expect((await started(at.storage)).sync.code).toBe(at.sync.code);
  });
});

describe('settings', () => {
  it('that changed last win on both computers', async () => {
    const home = await started();
    await home.sync.setNickname('Redwan');
    const away = await started();
    await away.sync.restore(home.sync.code);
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
    const { rows } = await server.pg.query<{ chosen: unknown }>('select chosen from settings');
    expect([at.settings, rows, at.sync.status]).toEqual([{ fov: 62 }, [{ chosen: { fov: 62 } }], 'synced']);
  });

  it('from before this phase are sent too', async () => {
    const at = browser();
    await at.sync.start(true);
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
    expect((await server.pg.query('select nickname from players')).rows).toEqual([{ nickname: 'Red' }]);
  });
});

describe('deleting your data', () => {
  it('removes it online and here', async () => {
    const at = await started();
    await at.sync.setNickname('Redwan');
    await at.play();
    await at.settle();
    const { code } = at.sync;
    expect(await at.sync.forget()).toBe('done');
    expect([await server.count('players'), await server.count('runs'), await server.count('settings')]).toEqual([0, 0, 0]);
    expect([at.sync.nickname, at.bests, await at.unsent(), at.sync.status]).toEqual([null, {}, 0, 'synced']);
    expect(at.sync.code).not.toBe(code);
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

  it('is not undone by another browser that had the same player', async () => {
    const home = await started();
    await home.sync.setNickname('Redwan');
    const away = await started();
    await away.sync.restore(home.sync.code);
    await home.sync.forget();
    await away.play();
    await away.settle();
    expect((await server.pg.query('select nickname from players')).rows).toEqual([{ nickname: null }]);
    expect([away.sync.nickname, await server.count('runs'), away.sync.status]).toEqual([null, 1, 'synced']);
  });
});

describe('two tabs', () => {
  it('stay the same player', async () => {
    const storage = new MemoryStorage();
    const first = await started(storage);
    const second = await started(storage);
    await Promise.all([first.play(), second.play()]);
    await Promise.all([first.settle(), second.settle()]);
    expect([await server.count('players'), await server.count('runs')]).toEqual([1, 2]);
    await first.sync.forget();
    await second.play();
    await second.settle();
    expect([second.sync.code, await server.count('players')]).toEqual([first.sync.code, 1]);
  });
});
