import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDoor } from '../server/door';

const HOME = 'https://typeshoot.example';
const KEY = 'the-key-of-clerk';
const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const clerk = pair();
const door = openDoor({ CLERK_SECRET_KEY: 'sk_test_shh' });

const encode = (what: unknown) => Buffer.from(JSON.stringify(what)).toString('base64url');
/** A proof as Clerk makes them. */
function proof(claims = {}, { kid = KEY, privateKey } = { kid: KEY, privateKey: clerk.privateKey }) {
  const now = Math.floor(Date.now() / 1000);
  const text = `${encode({ alg: 'RS256', typ: 'JWT', cat: 'cl_B7d4PD111AAA', kid })}.${encode({ sub: 'user_me', sid: 'sess_1', iss: 'https://clerk.example', azp: HOME, iat: now, nbf: now - 10, exp: now + 60, ...claims })}`;
  return `${text}.${sign('sha256', Buffer.from(text), privateKey).toString('base64url')}`;
}
const withProof = (token: string | null) => new Request(`${HOME}/api/sync`, { method: 'POST', ...(token !== null && { headers: { authorization: `Bearer ${token}` } }) });

/** What Clerk answers, by the end of the address. Everything else is not found. */
const answers = (list: Record<string, () => Response | Promise<Response>>) => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request, options?: RequestInit) => {
    const request = new Request(input, options);
    asked.push(`${request.method} ${request.url}`);
    const answer = Object.entries(list).find(([end]) => request.url.endsWith(end))?.[1];
    return answer ? answer() : Response.json({ errors: [{ code: 'resource_not_found', message: 'not found' }] }, { status: 404 });
  });
  return asked;
};
const keys = () => Response.json({ keys: [{ ...clerk.publicKey.export({ format: 'jwk' }), use: 'sig', alg: 'RS256', kid: KEY }] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the proof of who you are', () => {
  // Comes first, because the public key is remembered from then on.
  it('signs nobody out only because Clerk doesn’t answer', async () => {
    answers({ '/jwks': () => new Response('oops', { status: 503 }) });
    await expect(door.whoIs(withProof(proof()))).rejects.toThrow();
  });

  it('is only believed when Clerk made it, for this game, a moment ago', async () => {
    const asked = answers({ '/jwks': keys });
    expect(await door.whoIs(withProof(null))).toBeNull();
    expect(asked).toEqual([]);
    expect(await door.whoIs(withProof(proof()))).toBe('user_me');
    const now = Math.floor(Date.now() / 1000);
    const wrong = {
      nonsense: 'abc',
      'made by somebody else': proof({}, { kid: KEY, privateKey: pair().privateKey }),
      'made with an unknown key': proof({}, { kid: 'other', privateKey: pair().privateKey }),
      'too old': proof({ iat: now - 120, exp: now - 60 }),
      'for another website': proof({ azp: 'https://elsewhere.example' }),
      'not finished signing in': proof({ sts: 'pending' }),
      changed: proof().replace(/\.[^.]+\./, `.${encode({ sub: 'user_other', azp: HOME, iat: now, nbf: now, exp: now + 60 })}.`),
    };
    for (const [why, token] of Object.entries(wrong)) expect(await door.whoIs(withProof(token)), why).toBeNull();
  });

  it('is read without asking Clerk each time', async () => {
    const asked = answers({ '/jwks': keys });
    for (let i = 0; i < 5; i++) expect(await door.whoIs(withProof(proof()))).toBe('user_me');
    expect(asked.length).toBeLessThanOrEqual(1);
  });
});

describe('an account', () => {
  const user = () => Response.json({ object: 'user', id: 'user_me', email_addresses: [], phone_numbers: [], web3_wallets: [], external_accounts: [] });

  it('is looked for at Clerk itself', async () => {
    const asked = answers({ '/users/user_me': user });
    expect([await door.exists('user_me'), await door.exists('user_gone')]).toEqual([true, false]);
    expect(asked).toEqual(['GET https://api.clerk.com/v1/users/user_me', 'GET https://api.clerk.com/v1/users/user_gone']);
  });

  it('is deleted there, and it doesn’t matter if that already happened', async () => {
    const asked = answers({ '/users/user_me': () => Response.json({ object: 'user', id: 'user_me', deleted: true }) });
    await door.close('user_me');
    await door.close('user_gone');
    expect(asked).toEqual(['DELETE https://api.clerk.com/v1/users/user_me', 'DELETE https://api.clerk.com/v1/users/user_gone']);
  });

  it('is neither missing nor deleted while Clerk doesn’t answer', async () => {
    answers({ '/users/user_me': () => Response.json({ errors: [] }, { status: 500 }) });
    await expect(door.exists('user_me')).rejects.toThrow();
    await expect(door.close('user_me')).rejects.toThrow();
  });
});
