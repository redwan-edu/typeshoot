/** Clerk's forms, for signing in and for what belongs to your account. They lie outside the menu, so its looks don't reach them. */
import type { Account } from '../data/account';
import { add, button } from './parts';

/** Clerk notes in the address which of its pages you see. Left there, that page would open again with every visit. */
const tidyAddress = () => void (location.hash && history.replaceState(null, '', location.pathname));

export class AccountLayer {
  private end: (() => void) | null = null;

  constructor(private readonly account: Account, private readonly menu: HTMLElement) {}

  /** Fails if Clerk can't be loaded. `wanted` tells whether you are still waiting for it by then. */
  async open(form: 'entrance' | 'profile', wanted: () => boolean): Promise<void> {
    const clerk = await this.account.clerk();
    if (!wanted()) return;
    // Clerk has already let you in, and only the server of the game doesn't know yet.
    if (form === 'entrance' && clerk.user) {
      tidyAddress();
      return this.account.onChange(clerk.user.id);
    }
    this.close();
    const layer = add(document.body, 'div');
    layer.id = 'account';
    const box = add(layer, 'div');
    button(layer, 'Close', () => void this.close());
    // Neither the arrow keys nor Tab lead to what is behind.
    this.menu.inert = true;
    if (form === 'entrance') clerk.mountSignIn(box, { routing: 'hash', withSignUp: true });
    else clerk.mountUserProfile(box, { routing: 'hash' });
    this.end = () => {
      if (form === 'entrance') clerk.unmountSignIn(box);
      else clerk.unmountUserProfile(box);
      layer.remove();
      this.menu.inert = false;
      tidyAddress();
    };
  }

  /** Returns true if a form was open and is now closed. */
  close(): boolean {
    const { end } = this;
    this.end = null;
    end?.();
    return end !== null;
  }
}
