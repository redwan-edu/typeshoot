import type { BrowserClerk } from '@clerk/shared/types';
import { describe, expect, it, vi } from 'vitest';
import { Account, troubleOf } from '../src/data/account';
import { Failed, talkTo } from '../src/data/server';
import { TROUBLE } from '../src/ui/parts';

type Listener = (now: { user?: { id: string } | null }) => void;

/** Stands in for Clerk in the browser. */
function clerk(user: { id: string } | null = null) {
  let listener: Listener = () => {};
  const at = {
    user,
    get session() {
      return at.user && { getToken: async () => `proof of ${at.user!.id}` };
    },
    addListener: (one: Listener) => {
      listener = one;
      one({ user: at.user });
    },
    /** Between one person and the next, Clerk says for a moment that it doesn't know. */
    become: (user: { id: string } | null) => {
      listener({ user: undefined });
      at.user = user;
      listener({ user });
      listener({ user });
    },
    signOut: async (_: () => void) => at.become(null),
  };
  return at;
}
const accountWith = (one: ReturnType<typeof clerk>) => {
  const load = vi.fn(async () => one as unknown as BrowserClerk);
  const account = new Account(load);
  const heard: (string | null)[] = [];
  account.onChange = (user) => heard.push(user);
  return { account, load, heard };
};

describe('asking the server', () => {
  const nobody = async () => null;

  it('shows who you are, if you are somebody', async () => {
    const fetch = vi.fn(async (..._: unknown[]) => Response.json({ fine: true }));
    expect(await (await talkTo(fetch, async () => 'abc')('POST', '/api/x', { a: 1 })).json()).toEqual({ fine: true });
    await talkTo(fetch, nobody)('GET', '/api/x');
    expect(fetch.mock.calls).toMatchObject([
      ['/api/x', { method: 'POST', body: '{"a":1}', headers: { authorization: 'Bearer abc', 'content-type': 'application/json' } }],
      ['/api/x', { method: 'GET', headers: {} }],
    ]);
    expect((fetch.mock.calls[1]![1] as RequestInit).headers).toEqual({});
  });

  it('understands every kind of silence', async () => {
    await expect(talkTo(() => Promise.reject(new TypeError('x')), nobody)('GET', '/')).rejects.toMatchObject({ status: 0 });
    await expect(talkTo(async () => new Response('<html>', { status: 502 }), nobody)('GET', '/')).rejects.toMatchObject({ status: 502 });
    // Clerk can't be reached, so nothing is asked in your name, and nothing without it either.
    const fetch = vi.fn(async () => new Response());
    await expect(talkTo(fetch, () => Promise.reject(new Error('blocked')))('GET', '/')).rejects.toMatchObject({ status: 0 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says what is wrong in words that help', () => {
    for (const [status, trouble] of [[401, 'out'], [429, 'busy'], [500, 'offline'], [0, 'offline']] as const) {
      expect(troubleOf(new Failed(status))).toBe(trouble);
      expect(TROUBLE[trouble]).toMatch(/\.$/);
    }
    expect(troubleOf(new Error('blocked'))).toBe('offline');
  });
});

describe('your account', () => {
  it('loads nothing before it is needed, and then only once', async () => {
    const { account, load } = accountWith(clerk());
    expect([account.awake, load.mock.calls.length]).toEqual([false, 0]);
    expect(await Promise.all([account.proof(), account.proof()])).toEqual([null, null]);
    expect([account.awake, load.mock.calls.length]).toEqual([true, 1]);
  });

  it('tells once who has come or gone', async () => {
    const one = clerk();
    const { account, heard } = accountWith(one);
    await account.clerk();
    expect(heard).toEqual([]);
    one.become({ id: 'user_me' });
    expect(await account.proof()).toBe('proof of user_me');
    one.become({ id: 'user_other' });
    one.become(null);
    expect(heard).toEqual(['user_me', 'user_other', null]);
  });

  it('knows you again after a visit to Google', async () => {
    const { account, heard } = accountWith(clerk({ id: 'user_me' }));
    await account.clerk();
    expect(heard).toEqual(['user_me']);
  });

  it('makes no news of signing out by yourself, unless it didn’t work', async () => {
    const one = clerk({ id: 'user_me' });
    const { account, heard } = accountWith(one);
    await account.signOut();
    expect([heard, one.user]).toEqual([['user_me'], null]);
    one.become({ id: 'user_me' });
    one.signOut = () => Promise.reject(new Error('no internet'));
    await expect(account.signOut()).rejects.toThrow();
    one.become(null);
    expect(heard).toEqual(['user_me', 'user_me', null]);
  });

  it('can be tried again when something blocked it', async () => {
    const { account, load } = accountWith(clerk({ id: 'user_me' }));
    load.mockRejectedValueOnce(new Error('blocked'));
    await expect(account.proof()).rejects.toThrow('blocked');
    expect(account.awake).toBe(false);
    expect(await account.proof()).toBe('proof of user_me');
  });
});
