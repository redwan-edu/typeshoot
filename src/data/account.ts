/**
 * Accounts are kept by Clerk. You sign in with its own form, so a password never passes through the game.
 * Nothing of Clerk is loaded before somebody wants to sign in, or comes back with an account.
 */
import { loadClerkJSScript, loadClerkUIScript } from '@clerk/shared/loadClerkJsScript';
import type { BrowserClerk } from '@clerk/shared/types';
import type { ClerkUIConstructor } from '@clerk/shared/ui';
import { Failed } from './server';

/**
 * Clerk's publishable keys. Everybody may know them. The first is for the published game. The second is for trying things out,
 * with accounts of its own, and comes from .env.local.
 */
export const KEYS: Readonly<Record<'online' | 'here', string>> = {
  online: '',
  here: import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ?? '',
};

const keyHere = () => KEYS[['localhost', '127.0.0.1'].includes(location.hostname) ? 'here' : 'online'];

/** Without a key nobody can sign in here yet. Runs wait in the browser until then. */
export const signInOpen = (): boolean => keyHere() !== '';

/** What can go wrong with an account. */
export type Trouble = 'offline' | 'busy' | 'out';

export function troubleOf(error: unknown): Trouble {
  if (!(error instanceof Failed)) return 'offline';
  return error.status === 429 ? 'busy' : error.status === 401 ? 'out' : 'offline';
}

/** The colours of the menu. */
const LOOKS = {
  variables: {
    colorPrimary: '#e0872e', colorPrimaryForeground: '#140b03', colorDanger: '#ff9d8c', colorSuccess: '#a5dc92', colorNeutral: '#e9e2d0',
    colorBackground: '#1b1712', colorForeground: '#e9e2d0', colorMutedForeground: '#b3ab99', colorInput: '#14110d', colorInputForeground: '#e9e2d0',
    borderRadius: '2px', fontFamily: '"Chakra Petch", Bahnschrift, system-ui, sans-serif',
  },
  // The game deletes accounts itself, because the runs have to go too.
  elements: { profileSection__danger: { display: 'none' } },
};

/** Clerk stays on the page of the game: loading it anew would take a while. */
const stay = (to: string) => history.replaceState(null, '', to);

async function loadClerk(): Promise<BrowserClerk> {
  const publishableKey = keyHere();
  await Promise.all([loadClerkJSScript({ publishableKey }), loadClerkUIScript({ publishableKey })]);
  const { Clerk, __internal_ClerkUICtor: ClerkUI } = window as unknown as { Clerk: BrowserClerk; __internal_ClerkUICtor: ClerkUIConstructor };
  await Clerk.load({
    ui: { ClerkUI }, appearance: LOOKS, telemetry: false, routerPush: stay, routerReplace: stay,
    signInUrl: '/', signUpUrl: '/', signInFallbackRedirectUrl: '/', signUpFallbackRedirectUrl: '/',
  });
  return Clerk;
}

export class Account {
  /** Somebody has been let in, by their ID, or is gone: with Clerk's form, or in another tab. */
  onChange: (user: string | null) => void = () => {};
  private user: string | null = null;
  private loading: Promise<BrowserClerk> | null = null;

  constructor(private readonly load = loadClerk) {}

  /** Whether Clerk has been needed yet. */
  get awake(): boolean {
    return this.loading !== null;
  }

  clerk(): Promise<BrowserClerk> {
    return (this.loading ??= this.load().then(
      (clerk) => {
        clerk.addListener(({ user }) => {
          // Undefined: Clerk is just changing from one to the other.
          if (user === undefined || (user?.id ?? null) === this.user) return;
          this.user = user?.id ?? null;
          this.onChange(this.user);
        });
        return clerk;
      },
      (error: unknown) => {
        // Something blocks it, or there is no internet. The next time may go better.
        this.loading = null;
        throw error;
      },
    ));
  }

  /** Shows the server who you are, for one minute. Null if you aren't signed in. */
  async proof(): Promise<string | null> {
    return (await (await this.clerk()).session?.getToken()) ?? null;
  }

  async signOut(): Promise<void> {
    const clerk = await this.clerk();
    const { user } = this;
    // You have asked for it, so it is no news.
    this.user = null;
    try {
      await clerk.signOut(() => {});
    } catch (error) {
      this.user = user;
      throw error;
    }
  }
}
