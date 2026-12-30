/**
 * Who comes in: Cloudflare Turnstile keeps programs out, and Neon Auth knows the players.
 * Everything runs through the game's own address, so the cookies are its own and no browser blocks them.
 */
import { NEON_AUTH_SESSION_COOKIE_NAME, NEON_AUTH_SESSION_DATA_COOKIE_NAME, handleAuthProxyRequest, processAuthMiddleware, serializeSetCookie } from '@neon/auth/server';

export interface Keys {
  readonly NEON_AUTH_BASE_URL: string;
  /** Signs the cookies this server makes itself. */
  readonly COOKIE_SECRET: string;
  readonly TURNSTILE_SECRET: string;
  /** Addresses the game may be opened at, separated by commas. */
  readonly TURNSTILE_HOSTNAMES: string;
}

export interface User {
  readonly id: string;
  readonly email: string;
}
export interface Visitor {
  readonly user: User | null;
  /** For the answer: a session that is used stays valid. */
  readonly cookies: readonly string[];
}

export interface Door {
  /** Looks at the answer of Turnstile. Whoever passes gets a cookie. */
  admit(request: Request): Promise<Response>;
  /** The pass of a visitor who was admitted, or null. */
  passOf(request: Request): Promise<string | null>;
  /** With `sure`, Neon itself is asked. Otherwise the answer can be up to five minutes old. */
  whoIs(request: Request, sure: boolean): Promise<Visitor>;
  /** Passes a request on to Neon Auth. */
  account(request: Request, path: string): Promise<Response>;
  /** Back from Google. */
  welcome(request: Request): Promise<Response>;
  /** Cookies that end a session in this browser. */
  readonly farewell: readonly string[];
}

/** Only what the game uses. Neon Auth can do much more, such as managing other people's accounts. */
export const ACCOUNT_PATHS: Readonly<Record<string, 'GET' | 'POST'>> = {
  'list-accounts': 'GET',
  'sign-in/email': 'POST',
  'sign-in/social': 'POST',
  'sign-up/email': 'POST',
  'sign-out': 'POST',
  'change-password': 'POST',
  'revoke-other-sessions': 'POST',
  'email-otp/send-verification-otp': 'POST',
  'email-otp/verify-email': 'POST',
  'email-otp/request-password-reset': 'POST',
  'email-otp/reset-password': 'POST',
};

const ACTION = 'account';
const PASS = '__Host-typeshoot-human';
/** Hours a pass is good for. */
const PASS_LASTS = 12;
/** Neon Auth takes five sign-ins in ten seconds from one address, and to Neon all players come from this server. */
const BUSY = { tries: 3, wait: 3500 } as const;
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

const text = new TextEncoder();
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const unhex = (from: string) => Uint8Array.from((from.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));
const addressOf = (request: Request) => request.headers.get('cf-connecting-ip') ?? 'local';

function cookieOf(request: Request, name: string): string | null {
  for (const part of (request.headers.get('cookie') ?? '').split(/; */)) if (part.startsWith(`${name}=`)) return part.slice(name.length + 1);
  return null;
}

export function openDoor(keys: Keys): Door {
  const neon = { baseUrl: keys.NEON_AUTH_BASE_URL, cookieSecret: keys.COOKIE_SECRET, sameSite: 'lax' } as const;
  const signingKey = () => crypto.subtle.importKey('raw', text.encode(keys.COOKIE_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const wording = (pass: string) => text.encode(`human ${pass}`);

  return {
    async admit(request) {
      const { token } = (await request.json().catch(() => null)) as { token?: unknown } | null ?? {};
      if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return Response.json({ error: 'human' }, { status: 403 });
      let result: { success?: boolean; action?: string; hostname?: string; metadata?: { result_with_testing_key?: boolean } };
      try {
        const answer = await fetch(SITEVERIFY, {
          method: 'POST',
          body: new URLSearchParams({ secret: keys.TURNSTILE_SECRET, response: token, remoteip: addressOf(request) }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!answer.ok) throw new Error(`${answer.status}`);
        result = await answer.json();
      } catch (error) {
        console.error(JSON.stringify({ message: 'Turnstile did not answer', error: String(error) }));
        return Response.json({ error: 'Try again' }, { status: 503 });
      }
      const hostnames = keys.TURNSTILE_HOSTNAMES.split(',').map((name) => name.trim()).filter(Boolean);
      // Cloudflare's keys for testing name no action. The real key never says that it is one of them.
      const rightAction = result.action === ACTION || result.metadata?.result_with_testing_key === true;
      if (result.success !== true || !rightAction || !hostnames.includes(result.hostname ?? '')) {
        console.warn(JSON.stringify({ message: 'not admitted', ...result }));
        return Response.json({ error: 'human' }, { status: 403 });
      }
      const pass = `${Date.now() + PASS_LASTS * 3_600_000}.${crypto.randomUUID()}`;
      const seal = hex(await crypto.subtle.sign('HMAC', await signingKey(), wording(pass)));
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store', 'set-cookie': `${PASS}=${pass}.${seal}; Path=/; Max-Age=${PASS_LASTS * 3600}; HttpOnly; Secure; SameSite=Lax` } });
    },

    async passOf(request) {
      const [, pass, until, seal] = /^((\d{13})\.[0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(cookieOf(request, PASS) ?? '') ?? [];
      if (!pass || !seal || Number(until) < Date.now()) return null;
      return (await crypto.subtle.verify('HMAC', await signingKey(), unhex(seal), wording(pass))) ? pass : null;
    },

    async whoIs(request, sure) {
      if (!cookieOf(request, NEON_AUTH_SESSION_COOKIE_NAME)) return { user: null, cookies: [] };
      const question = new URL('/api/auth/get-session', request.url);
      if (sure) question.searchParams.set('disableCookieCache', 'true');
      const headers = new Headers({ cookie: request.headers.get('cookie')!, 'user-agent': request.headers.get('user-agent') ?? '' });
      const answer = await handleAuthProxyRequest({ ...neon, request: new Request(question, { headers }), path: 'get-session' });
      // Without an answer nobody is signed out. The game tries again later.
      if (!answer.ok) throw new Error(`Neon Auth said ${answer.status}`);
      const session = (await answer.json()) as { user?: User } | null;
      return { user: session?.user ? { id: session.user.id, email: session.user.email } : null, cookies: answer.headers.getSetCookie() };
    },

    async account(request, path) {
      const body = request.method === 'POST' ? await request.text() : undefined;
      for (let tries = 1; ; tries++) {
        const answer = await handleAuthProxyRequest({ ...neon, request: new Request(request.url, { method: request.method, headers: request.headers, body }), path });
        if (answer.status !== 429 || tries === BUSY.tries) return answer;
        await new Promise((done) => setTimeout(done, BUSY.wait * (0.7 + 0.6 * Math.random())));
      }
    },

    async welcome(request) {
      const { pathname } = new URL(request.url);
      const result = await processAuthMiddleware({ ...neon, request, pathname, skipRoutes: [pathname], loginUrl: '/' });
      const cookies = result.action === 'redirect_oauth' ? result.cookies : [];
      const signedIn = cookies.some((cookie) => cookie.startsWith(`${NEON_AUTH_SESSION_COOKIE_NAME}=`));
      const headers = new Headers({ location: signedIn ? '/?player' : '/?player=failed', 'cache-control': 'no-store' });
      for (const cookie of cookies) headers.append('set-cookie', cookie);
      return new Response(null, { status: 303, headers });
    },

    farewell: [NEON_AUTH_SESSION_COOKIE_NAME, NEON_AUTH_SESSION_DATA_COOKIE_NAME].map((name) => serializeSetCookie({ name, value: '', path: '/', maxAge: 0, httpOnly: true, secure: true, sameSite: 'lax' })),
  };
}
