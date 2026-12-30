import { Failed, type Ask } from './server';

/** What can go wrong with an account. */
export type Trouble = 'offline' | 'busy' | 'human' | 'match' | 'unconfirmed' | 'email' | 'code' | 'late' | 'password' | 'current' | 'out';

const MEANING: Readonly<Record<string, Trouble>> = {
  human: 'human',
  INVALID_EMAIL_OR_PASSWORD: 'match',
  EMAIL_NOT_VERIFIED: 'unconfirmed',
  INVALID_EMAIL: 'email',
  VALIDATION_ERROR: 'email',
  INVALID_OTP: 'code',
  USER_NOT_FOUND: 'code',
  OTP_EXPIRED: 'late',
  TOO_MANY_ATTEMPTS: 'late',
  PASSWORD_TOO_SHORT: 'password',
  PASSWORD_TOO_LONG: 'password',
  INVALID_PASSWORD: 'current',
};

export function troubleOf(error: unknown): Trouble {
  if (!(error instanceof Failed)) return 'offline';
  return MEANING[error.code] ?? (error.status === 429 ? 'busy' : error.status === 401 ? 'out' : 'offline');
}

/** Everything the game does with an account at Neon Auth. Passwords are only passed on, and kept nowhere. */
export class Account {
  constructor(private readonly ask: Ask) {}

  /** An address that isn't confirmed yet gets a new code. */
  signIn(email: string, password: string): Promise<'done' | Trouble> {
    return this.send('sign-in/email', { email, password });
  }
  /** Sends a code. For an address that already has an account nothing arrives, so nobody can find out who plays here. */
  create(email: string, password: string): Promise<'done' | Trouble> {
    // Neon Auth wants a name. Yours in the game is your nickname, which you choose later.
    return this.send('sign-up/email', { email, password, name: 'Survivor' });
  }
  /** The right code also signs you in. */
  confirm(email: string, code: string): Promise<'done' | Trouble> {
    return this.send('email-otp/verify-email', { email, otp: code });
  }
  sendCode(email: string): Promise<'done' | Trouble> {
    return this.send('email-otp/send-verification-otp', { email, type: 'email-verification' });
  }
  forgot(email: string): Promise<'done' | Trouble> {
    return this.send('email-otp/request-password-reset', { email });
  }
  /** Ends every session, and begins a new one here. Also gives a first password to somebody who only used Google. */
  async reset(email: string, code: string, password: string): Promise<'done' | Trouble> {
    const result = await this.send('email-otp/reset-password', { email, otp: code, password });
    return result === 'done' ? this.signIn(email, password) : result;
  }
  /** Signs out everywhere else. */
  change(currentPassword: string, newPassword: string): Promise<'done' | Trouble> {
    return this.send('change-password', { currentPassword, newPassword, revokeOtherSessions: true });
  }
  leaveOthers(): Promise<'done' | Trouble> {
    return this.send('revoke-other-sessions', {});
  }

  /** How you can sign in. */
  async ways(): Promise<{ google: boolean; password: boolean } | Trouble> {
    try {
      const ways = ((await (await this.ask('GET', '/api/auth/list-accounts')).json()) as { providerId: string }[]).map(({ providerId }) => providerId);
      return { google: ways.includes('google'), password: ways.includes('credential') };
    } catch (error) {
      return troubleOf(error);
    }
  }

  /** The page of Google to go to. It comes back to the game by way of the server. */
  async google(): Promise<{ page: string } | Trouble> {
    const back = `${location.origin}/api/welcome`;
    try {
      const { url } = (await (await this.ask('POST', '/api/auth/sign-in/social', { provider: 'google', callbackURL: back, errorCallbackURL: back })).json()) as { url: string };
      return { page: url };
    } catch (error) {
      return troubleOf(error);
    }
  }

  private async send(what: string, body: unknown): Promise<'done' | Trouble> {
    try {
      await this.ask('POST', `/api/auth/${what}`, body);
      return 'done';
    } catch (error) {
      return troubleOf(error);
    }
  }
}
