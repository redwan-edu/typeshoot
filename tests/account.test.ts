import { describe, expect, it, vi } from 'vitest';
import { Account } from '../src/data/account';
import { Human } from '../src/data/human';
import { Failed, talkTo } from '../src/data/server';
import { TROUBLE, mistakeIn } from '../src/ui/parts';

const refuse = (status: number, body: unknown = {}) => async () => Response.json(body, { status });

describe('asking the server', () => {
  it('proves once that a person is here, and then asks again', async () => {
    const fetch = vi.fn(async () => Response.json({ fine: true })).mockImplementationOnce(refuse(403, { error: 'human' }));
    const prove = vi.fn(async () => true);
    expect(await (await talkTo(fetch, prove)('POST', '/api/x', { a: 1 })).json()).toEqual({ fine: true });
    expect([fetch.mock.calls.length, prove.mock.calls.length]).toEqual([2, 1]);
    expect(fetch.mock.calls[1]).toMatchObject(['/api/x', { method: 'POST', body: '{"a":1}' }]);
  });

  it('gives up when that doesn’t work, or doesn’t help', async () => {
    for (const [proved, asked] of [[false, 1], [true, 2]] as const) {
      const fetch = vi.fn(refuse(403, { error: 'human' }));
      await expect(talkTo(fetch, async () => proved)('GET', '/api/x')).rejects.toMatchObject({ status: 403, code: 'human' });
      expect(fetch).toHaveBeenCalledTimes(asked);
    }
  });

  it('checks for robots only on the page that wants something: nobody who just plays meets it', async () => {
    // There is no page here to show anything on, so whatever it tried would fail loudly.
    const asker = vi.fn(() => null);
    await expect(new Human(asker).prove()).resolves.toBe(false);
    expect(asker).toHaveBeenCalledOnce();
  });

  it('understands every kind of silence', async () => {
    const never = async () => true;
    await expect(talkTo(() => Promise.reject(new TypeError('x')), never)('GET', '/')).rejects.toMatchObject({ status: 0 });
    await expect(talkTo(async () => new Response('<html>', { status: 502 }), never)('GET', '/')).rejects.toMatchObject({ status: 502, code: '' });
  });
});

describe('what you write', () => {
  it('is only refused when it can’t be right', () => {
    for (const good of ['me@example.com', ' first.last+game@sub.example.co.uk ', 'আমি@example.com']) expect(mistakeIn('email', good), good).toBeNull();
    for (const bad of ['me', 'me@example', '@example.com', 'me @example.com']) expect(mistakeIn('email', bad), bad).toBe('email');
    expect(['1234567', '12345678', 'x'.repeat(129)].map((text) => mistakeIn('fresh', text))).toEqual(['password', null, 'password']);
    expect(['123456', '123 456', '12345', 'abcdef'].map((text) => mistakeIn('code', text))).toEqual([null, null, 'code', 'code']);
    // An old password may have any length.
    expect(mistakeIn('password', 'x')).toBeNull();
  });
});

describe('your account', () => {
  const with_ = (error: Failed) => new Account(() => Promise.reject(error));

  it('says what is wrong in words that help', async () => {
    const cases = [
      [401, 'INVALID_EMAIL_OR_PASSWORD', 'match'], [403, 'EMAIL_NOT_VERIFIED', 'unconfirmed'], [400, 'VALIDATION_ERROR', 'email'], [400, 'INVALID_OTP', 'code'],
      [400, 'OTP_EXPIRED', 'late'], [403, 'TOO_MANY_ATTEMPTS', 'late'], [400, 'PASSWORD_TOO_SHORT', 'password'], [400, 'INVALID_PASSWORD', 'current'],
      [401, 'UNAUTHORIZED', 'out'], [429, '', 'busy'], [403, 'human', 'human'], [500, '', 'offline'], [0, '', 'offline'],
    ] as const;
    for (const [status, code, trouble] of cases) {
      expect(await with_(new Failed(status, code)).signIn('a', 'b'), code).toBe(trouble);
      expect(TROUBLE[trouble]).toMatch(/\.$/);
    }
  });

  it('is signed in right after a new password, but not after a wrong code', async () => {
    const asked: string[] = [];
    const good = new Account(async (_, address) => (asked.push(address), Response.json({})));
    expect(await good.reset('me@example.com', '123456', 'a new one')).toBe('done');
    expect(asked).toEqual(['/api/auth/email-otp/reset-password', '/api/auth/sign-in/email']);
    expect(await with_(new Failed(400, 'INVALID_OTP')).reset('me@example.com', '1', 'a new one')).toBe('code');
  });

  it('knows how you can sign in', async () => {
    const ways = (...ids: string[]) => new Account(async () => Response.json(ids.map((providerId) => ({ providerId })))).ways();
    expect(await ways('google')).toEqual({ google: true, password: false });
    expect(await ways('credential', 'google')).toEqual({ google: true, password: true });
    expect(await with_(new Failed(401)).ways()).toBe('out');
  });
});
