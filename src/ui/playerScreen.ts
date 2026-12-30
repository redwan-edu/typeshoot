/** Your player: signing in, and everything about your account. */
import type { Account, Trouble } from '../data/account';
import type { Sync } from '../data/sync';
import { TROUBLE, add, button, form, say, section, type Page } from './parts';

export interface Online {
  readonly sync: Sync;
  readonly account: Account;
}
/** Draws the page again, with a line about what happened. */
type Draw = (message?: string, wrong?: boolean) => void;

export function showPlayer({ body, isOpen }: Page, online: Online, message = '', wrong = false): void {
  const draw: Draw = (message = '', wrong = false) => {
    if (!isOpen()) return;
    body.replaceChildren();
    body.classList.toggle('player', online.sync.account !== null);
    if (online.sync.account) {
      nicknamePart(body, online);
      accountPart(body, online, draw);
      passwordPart(body, online, draw);
      deletePart(body, online, draw);
    } else new Entrance(body, online, draw).signIn();
    if (message) say(body, message, wrong);
  };
  draw(message, wrong);
}

/** For somebody who isn't signed in. One step at a time, and what you have written stays. */
class Entrance {
  private email = '';

  constructor(private readonly body: HTMLElement, private readonly online: Online, private readonly draw: Draw) {}

  signIn(): void {
    const { runs } = this.online.sync;
    const part = this.step('Sign in', 'Playing needs no account. Sign in to join the leaderboards and to have your scores on every computer.');
    if (runs > 0) add(part, 'p', runs === 1 ? 'The run you have played here comes along.' : `The ${runs} runs you have played here come along.`);
    this.google(part);
    const { email, password } = form(part, ['email', 'password'], 'Sign in', async (values) => {
      this.email = values.email.trim();
      const result = await this.online.account.signIn(this.email, values.password);
      if (result === 'unconfirmed') return this.confirm(values.password);
      await this.enter(part, result);
    });
    email.value = this.email;
    this.links(part, ['Create an account', () => this.create()], ['Forgot password', () => this.forgot()]);
    (this.email ? password : email).focus();
  }

  private create(): void {
    const part = this.step('Create an account');
    this.google(part);
    const { email } = form(part, ['email', 'fresh'], 'Create account', async ({ email, fresh }) => {
      this.email = email.trim();
      const result = await this.online.account.create(this.email, fresh);
      if (result === 'done') this.confirm(fresh);
      else say(part, TROUBLE[result], true);
    });
    email.value = this.email;
    this.links(part, ['I have an account', () => this.signIn()]);
    const privacy = add(this.links(part), 'a', 'What is stored about you');
    Object.assign(privacy, { href: '/privacy.html', target: '_blank' });
    email.focus();
  }

  /** `password` is only for signing in should the code already have been used, for example in another tab. */
  private confirm(password: string): void {
    const { account } = this.online;
    const part = this.step('Check your email', `A code is on its way to ${this.email}. It works for 5 minutes.`);
    form(part, ['code'], 'Confirm', async ({ code }) => {
      const result = await account.confirm(this.email, code.replace(/\D/g, ''));
      await this.enter(part, result === 'code' && (await account.signIn(this.email, password)) === 'done' ? 'done' : result);
    }).code.focus();
    this.again(part, () => account.sendCode(this.email));
    add(part, 'p', 'Nothing there? Look among the spam. If you already have an account, sign in instead.').className = 'small-print';
    this.links(part, ['Sign in', () => this.signIn()]);
  }

  private forgot(): void {
    const part = this.step('Forgot password', 'You get a code by email, and choose a new password.');
    const { email } = form(part, ['email'], 'Send code', async ({ email }) => {
      this.email = email.trim();
      const result = await this.online.account.forgot(this.email);
      if (result === 'done') this.reset();
      else say(part, TROUBLE[result], true);
    });
    email.value = this.email;
    this.links(part, ['Back', () => this.signIn()]);
    email.focus();
  }

  private reset(): void {
    const part = this.step('New password', `If ${this.email} has an account, a code is on its way there. It works for 5 minutes.`);
    form(part, ['code', 'fresh'], 'Save and sign in', async ({ code, fresh }) => {
      await this.enter(part, await this.online.account.reset(this.email, code.replace(/\D/g, ''), fresh));
    }).code.focus();
    this.again(part, () => this.online.account.forgot(this.email));
    this.links(part, ['Back', () => this.signIn()]);
  }

  private step(title: string, text = ''): HTMLElement {
    this.body.replaceChildren();
    const part = section(this.body, title, text);
    part.classList.add('entrance');
    return part;
  }

  private google(part: HTMLElement): void {
    const to = button(part, 'Continue with Google', async () => {
      const answer = await this.online.account.google();
      if (typeof answer === 'string') return say(part, TROUBLE[answer], true);
      location.assign(answer.page);
      // Until the other page is there.
      await new Promise(() => {});
    }, 'google');
    to.insertAdjacentHTML('afterbegin', GOOGLE);
    add(part, 'p', 'or').className = 'or';
  }

  private again(part: HTMLElement, send: () => Promise<'done' | Trouble>): void {
    this.links(part, ['Send a new code', async () => {
      const result = await send();
      say(part, result === 'done' ? 'A new code is on its way. The old one no longer works.' : TROUBLE[result], result !== 'done');
    }]);
  }

  private links(part: HTMLElement, ...links: (readonly [text: string, open: () => Promise<void> | void])[]): HTMLElement {
    const row = part.querySelector<HTMLElement>(':scope > .row') ?? add(part, 'div');
    row.className = 'row';
    // Stays last, below everything that is added.
    part.append(row);
    for (const [text, open] of links) button(row, text, open, 'link');
    return row;
  }

  private async enter(part: HTMLElement, result: 'done' | Trouble): Promise<void> {
    if (result !== 'done') return say(part, TROUBLE[result], true);
    if (!(await this.online.sync.arrive())) return say(part, TROUBLE.offline, true);
    const { nickname } = this.online.sync;
    this.draw(nickname ? `Welcome back, ${nickname}.` : 'You are in. Choose a nickname to appear on the leaderboards.');
  }
}

function nicknamePart(body: HTMLElement, { sync }: Online): void {
  const part = section(body, 'Nickname', 'Shown on the leaderboards. 3 to 16 letters, numbers or spaces.');
  const { nickname: input } = form(part, ['nickname'], 'Save', async ({ nickname }) => {
    const result = await sync.setNickname(nickname);
    if (result !== 'unusable') input.value = sync.nickname ?? '';
    // The advice to choose one has been followed.
    if (result === 'saved') body.querySelector(':scope > output')?.remove();
    say(part, {
      saved: 'Saved.',
      later: 'Saved on this computer. It goes online as soon as the server can be reached.',
      unusable: 'Use 3 to 16 letters, numbers or spaces, with at least one letter.',
      refused: 'That name can’t be used. Please choose another.',
      out: TROUBLE.out,
    }[result], result !== 'saved' && result !== 'later');
  });
  input.value = sync.nickname ?? '';
  if (sync.nicknameRefused) say(part, 'Your last choice can’t be used. Please choose another.', true);
  if (!sync.nickname) input.focus();
}

function accountPart(body: HTMLElement, { sync, account }: Online, draw: Draw): void {
  const part = section(body, 'Account', sync.account!.email);
  const row = add(part, 'div');
  button(row, 'Sign out', async () => {
    const result = await sync.leave();
    if (result === 'done') draw('You are signed out.');
    else say(part, TROUBLE[result], true);
  });
  button(row, 'Sign out other devices', async () => {
    const result = await account.leaveOthers();
    if (result === 'out') return void sync.sync(true).then(() => draw(TROUBLE.out, true));
    say(part, result === 'done' ? 'You are signed in only here now.' : TROUBLE[result], result !== 'done');
  });
}

function passwordPart(body: HTMLElement, { sync, account }: Online, draw: Draw): void {
  const { email } = sync.account!;
  const part = section(body, 'Password');
  const note = add(part, 'p', 'One moment …');

  const byCode = () => {
    note.textContent = `A code is on its way to ${email}. It works for 5 minutes. Afterwards you are signed in only here.`;
    part.querySelectorAll('form, div').forEach((one) => one.remove());
    form(part, ['code', 'fresh'], 'Save', async ({ code, fresh }) => {
      const result = await account.reset(email, code.replace(/\D/g, ''), fresh);
      if (result !== 'done') return say(part, TROUBLE[result], true);
      await sync.arrive();
      draw('Your new password is saved.');
    }).code.focus();
  };
  const sendCode = async () => {
    const result = await account.forgot(email);
    if (result === 'done') byCode();
    else say(part, TROUBLE[result], true);
  };

  void account.ways().then(async (ways) => {
    if (!part.isConnected) return;
    if (ways === 'out') {
      await sync.sync(true);
      return draw(TROUBLE.out, true);
    }
    if (typeof ways === 'string') return void (note.textContent = TROUBLE[ways]);
    if (!ways.password) {
      note.textContent = 'You sign in with Google. With a password you can also sign in without it.';
      return void button(add(part, 'div'), 'Set a password', sendCode);
    }
    note.textContent = ways.google ? 'You can sign in with Google or with this password.' : 'A new password signs you out on other devices.';
    const { current, fresh } = form(part, ['current', 'fresh'], 'Change password', async (values) => {
      const result = await account.change(values.current, values.fresh);
      if (result === 'done') current.value = fresh.value = '';
      say(part, result === 'done' ? 'Your new password is saved.' : TROUBLE[result], result !== 'done');
    });
    const row = add(part, 'div');
    row.className = 'row';
    button(row, 'Forgot password', sendCode, 'link');
  });
}

function deletePart(body: HTMLElement, { sync }: Online, draw: Draw): void {
  const part = section(body, 'Delete account', 'Removes your account, nickname, runs and settings from the server, and your scores from this browser.');
  const row = add(part, 'div');
  const ask = button(row, 'Delete account', () => {
    row.replaceChildren();
    add(row, 'span', 'This can’t be undone.');
    const keep = button(row, 'Keep it', () => (row.replaceChildren(ask), ask.focus()));
    button(row, 'Delete everything', async () => {
      const result = await sync.forget();
      if (result === 'done') draw('Your account and everything in it is deleted.');
      else say(part, `${TROUBLE[result]} Nothing was deleted.`, true);
    }, 'danger');
    keep.focus();
  }, 'danger');
}

/** Google asks for its own sign on this button, unchanged. */
const GOOGLE =
  '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
