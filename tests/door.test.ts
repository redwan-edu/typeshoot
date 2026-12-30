import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDoor } from '../server/door';

const HOME = 'https://typeshoot.example';
const keys = { NEON_AUTH_BASE_URL: 'https://neon.example/auth', COOKIE_SECRET: 'a secret that is long enough to sign', TURNSTILE_SECRET: 'shh', TURNSTILE_HOSTNAMES: 'typeshoot.example' };
const door = openDoor(keys);

/** What Turnstile, or Neon Auth, answers. */
const answers = (...list: (() => Response | Promise<Response>)[]) => {
  const fetch = vi.fn(async (..._: unknown[]) => (list.length > 1 ? list.shift()! : list[0]!)());
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
const verdict = (changes = {}) => () => Response.json({ success: true, action: 'account', hostname: 'typeshoot.example', ...changes });
const show = (body: unknown = { token: 'token' }) => door.admit(new Request(`${HOME}/api/human`, { method: 'POST', body: JSON.stringify(body) }));
const cookieOf = (answer: Response) => answer.headers.getSetCookie()[0]?.split(';')[0] ?? '';
const withCookie = (cookie: string, path = '/api/leaderboard') => new Request(HOME + path, { headers: { cookie } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Turnstile', () => {
  it('lets a person in for some hours', async () => {
    const fetch = answers(verdict());
    const answer = await show();
    expect(answer.status).toBe(204);
    expect(answer.headers.getSetCookie()[0]).toMatch(/^__Host-[\w-]+=.+; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Lax$/);
    expect(String((fetch.mock.calls[0]![1] as RequestInit).body)).toBe('secret=shh&response=token&remoteip=local');
    const cookie = cookieOf(answer);
    expect(await door.passOf(withCookie(`other=1; ${cookie}`))).toBeTruthy();
    vi.useFakeTimers({ now: Date.now() + 12.1 * 3_600_000 });
    expect(await door.passOf(withCookie(cookie))).toBeNull();
  });

  it('gives everybody a pass of their own, which nobody can write themselves', async () => {
    answers(verdict());
    const [one, two] = [cookieOf(await show()), cookieOf(await show())];
    expect(await door.passOf(withCookie(one))).not.toBe(await door.passOf(withCookie(two)));
    const later = one.replace(/=(\d{13})/, (_, until: string) => `=${Number(until) + 1}`);
    for (const fake of ['', later, one.slice(0, -1) + (one.endsWith('0') ? '1' : '0'), `${one}0`, one.replace(/\.[^.]*$/, '')]) expect(await door.passOf(withCookie(fake)), fake).toBeNull();
    expect(await openDoor({ ...keys, COOKIE_SECRET: 'another secret that is long enough' }).passOf(withCookie(one))).toBeNull();
  });

  it('turns everything else away', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const wrong of [{ success: false }, { success: 'yes' }, { action: 'other' }, { action: undefined }, { hostname: 'localhost' }, { hostname: undefined }, { hostname: 'typeshoot.example.elsewhere.com' }]) {
      answers(verdict(wrong));
      const answer = await show();
      expect([answer.status, answer.headers.getSetCookie()], JSON.stringify(wrong)).toEqual([403, []]);
    }
    const fetch = answers(verdict());
    for (const body of [null, {}, { token: '' }, { token: 5 }, { token: 'x'.repeat(2049) }]) expect((await show(body)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
    // Without a list of addresses nobody gets in.
    const shut = openDoor({ ...keys, TURNSTILE_HOSTNAMES: '' });
    answers(verdict({ hostname: '' }));
    expect((await shut.admit(new Request(HOME, { method: 'POST', body: '{"token":"x"}' }))).status).toBe(403);
  });

  it('lets nobody in while it can’t be reached', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const broken of [() => Promise.reject(new Error('gone')), () => new Response('oops', { status: 502 }), () => new Response('<html>')]) {
      answers(broken);
      expect((await show()).status).toBe(503);
    }
  });

  it('accepts Cloudflare’s keys for testing only where they are expected', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    answers(verdict({ action: undefined, hostname: 'example.com', metadata: { result_with_testing_key: true } }));
    expect((await show()).status).toBe(403);
    expect((await openDoor({ ...keys, TURNSTILE_HOSTNAMES: 'example.com' }).admit(new Request(HOME, { method: 'POST', body: '{"token":"x"}' }))).status).toBe(204);
  });
});

const TOKEN = '__Secure-neon-auth.session_token';
const session = { session: { expiresAt: '2099-01-01', createdAt: '2026-01-01', updatedAt: '2026-01-01' }, user: { id: 'me', email: 'me@example.com', name: 'Real Name', role: 'admin', createdAt: '2026-01-01', updatedAt: '2026-01-01' } };

describe('Neon Auth', () => {
  it('is only asked about somebody who has a session', async () => {
    const fetch = answers(() => Response.json(session));
    expect(await door.whoIs(withCookie('other=1'), true)).toEqual({ user: null, cookies: [] });
    expect(fetch).not.toHaveBeenCalled();
    // Nothing but the ID and the email address goes on.
    expect((await door.whoIs(withCookie(`${TOKEN}=abc`), true)).user).toEqual({ id: 'me', email: 'me@example.com' });
  });

  it('signs nobody out only because it doesn’t answer', async () => {
    answers(() => new Response('oops', { status: 503 }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(door.whoIs(withCookie(`${TOKEN}=abc`), true)).rejects.toThrow('503');
  });

  it('is asked again when it is busy', async () => {
    vi.useFakeTimers();
    const fetch = answers(() => new Response('{}', { status: 429 }), () => Response.json({ done: true }));
    const answer = door.account(new Request(`${HOME}/api/auth/sign-in/email`, { method: 'POST', body: '{"email":"me"}', headers: { origin: HOME } }), 'sign-in/email');
    await vi.advanceTimersByTimeAsync(5000);
    expect((await answer).status).toBe(200);
    expect(fetch.mock.calls.map(([address, options]) => [address, (options as RequestInit).body])).toEqual(Array(2).fill(['https://neon.example/auth/sign-in/email', '{"email":"me"}']));
  });

  it('welcomes you back from Google, or tells that it didn’t work', async () => {
    const back = '/api/welcome?neon_auth_session_verifier=v';
    answers(() => Response.json(null, { headers: { 'set-cookie': `${TOKEN}=abc; Path=/; HttpOnly; Secure; SameSite=None; Partitioned` } }));
    const good = await door.welcome(withCookie('__Secure-neon-auth.session_challenge=c', back));
    expect([good.status, good.headers.get('location')]).toEqual([303, '/?player']);
    expect(good.headers.getSetCookie()[0]).toBe(`${TOKEN}=abc; Path=/; HttpOnly; Secure; SameSite=Lax`);
    // Refused by Google, opened by hand, or an answer without a session.
    answers(() => Response.json(null));
    for (const [cookie, path] of [['', '/api/welcome?error=access_denied'], ['', '/api/welcome'], ['', back], ['__Secure-neon-auth.session_challenge=c', back]] as const) {
      expect((await door.welcome(withCookie(cookie, path))).headers.get('location')).toBe('/?player=failed');
    }
  });

  it('is forgotten completely when you leave', () => {
    expect(door.farewell.map((cookie) => cookie.split('=')[0])).toEqual([TOKEN, '__Secure-neon-auth.local.session_data']);
    for (const cookie of door.farewell) expect(cookie).toContain('Max-Age=0');
  });
});
