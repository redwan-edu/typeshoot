/** Your player: signing in, and everything about your account. */
import { signInOpen } from '../data/account';
import type { Sync } from '../data/sync';
import type { AccountLayer } from './accountLayer';
import { SOON, TROUBLE, add, button, say, section, type Page } from './parts';

export interface Online {
  readonly sync: Sync;
  readonly account: AccountLayer;
}
/** Draws the page again, with a line about what happened. */
type Draw = (message?: string, wrong?: boolean) => void;

/** With `enter`, the form for signing in opens at once. */
export function showPlayer(page: Page, online: Online, message = '', wrong = false, enter = false): void {
  const { body, isOpen } = page;
  const draw: Draw = (message = '', wrong = false) => {
    if (!isOpen()) return;
    body.replaceChildren();
    page.keep = undefined;
    body.classList.toggle('player', online.sync.account !== null);
    if (online.sync.account) {
      nicknamePart(page, online);
      accountPart(page, online, draw);
      deletePart(body, online, draw);
    } else entrance(page, online, enter);
    enter = false;
    if (message) say(body, message, wrong);
  };
  draw(message, wrong);
}

/** For somebody who isn't signed in. */
function entrance({ body, isOpen }: Page, { sync, account }: Online, enter: boolean): void {
  if (!signInOpen()) return void section(body, 'Sign in', SOON);
  const part = section(body, 'Sign in', 'Playing needs no account. Sign in to join the leaderboards and to have your scores on every computer.');
  part.classList.add('entrance');
  const { runs } = sync;
  if (runs > 0) add(part, 'p', runs === 1 ? 'The run you have played here comes along.' : `The ${runs} runs you have played here come along.`);
  const open = button(part, 'Sign in or create an account', () => account.open('entrance', isOpen).catch(() => say(part, BLOCKED, true)));
  const row = add(part, 'div');
  row.className = 'row';
  Object.assign(add(row, 'a', 'What is stored about you'), { href: '/privacy.html', target: '_blank' });
  open.focus();
  if (enter) open.click();
}
const BLOCKED = 'Signing in can’t be reached. If you use an ad blocker, switch it off for this page and try again.';

/** Saves the nickname in the field and tells how that went. Returns false if you have to choose another. */
export async function saveNickname(sync: Sync, field: { value: string; focus(): void }, tell: (text: string, wrong: boolean) => void): Promise<boolean> {
  if (!field.value.trim()) return true;
  const result = await sync.setNickname(field.value);
  if (result !== 'unusable') field.value = sync.nickname ?? '';
  const kept = result === 'saved' || result === 'later';
  if (!kept) field.focus();
  tell({
    saved: 'Saved.',
    later: 'Saved on this computer. It goes online as soon as the server can be reached.',
    unusable: 'Use 3 to 16 letters, numbers or spaces, with at least one letter.',
    refused: 'That name can’t be used. Please choose another.',
    out: TROUBLE.out,
  }[result], !kept);
  return kept;
}

function nicknamePart(page: Page, { sync }: Online): void {
  const { body } = page;
  const part = section(body, 'Nickname', 'Shown on the leaderboards. 3 to 16 letters, numbers or spaces.');
  const form = add(part, 'form');
  const line = add(form, 'label');
  add(line, 'span', 'Nickname');
  const input = Object.assign(add(line, 'input'), { name: 'nickname', autocomplete: 'off', maxLength: 24, spellcheck: false });
  // Enter does the same as the button.
  form.addEventListener('submit', (e) => (e.preventDefault(), save.click()));
  const save = button(form, 'Save', async () => {
    if (!input.value.trim()) return input.focus();
    await keep();
  });
  const keep = () => saveNickname(sync, input, (text, wrong) => {
    // The advice to choose one has been followed.
    if (!wrong) body.querySelector(':scope > output')?.remove();
    say(part, text, wrong);
  });
  page.keep = keep;
  // Loading the page again would lose a name that is only written, so the browser asks first.
  window.onbeforeunload = (e) => {
    const written = input.value.trim();
    if (input.isConnected && written && written !== sync.nickname) e.preventDefault();
  };
  input.value = sync.nickname ?? '';
  if (sync.nicknameRefused) say(part, 'Your last choice can’t be used. Please choose another.', true);
  if (!sync.nickname) input.focus();
}

function accountPart({ body, isOpen }: Page, { sync, account }: Online, draw: Draw): void {
  const part = section(body, 'Account', 'Your email address, your password, and where you are signed in.');
  const row = add(part, 'div');
  button(row, 'Manage account', () => account.open('profile', isOpen).catch(() => say(part, BLOCKED, true)));
  button(row, 'Sign out', async () => {
    const result = await sync.leave();
    if (result === 'done') draw('You are signed out.');
    else say(part, TROUBLE[result], true);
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
      else say(part, `${TROUBLE[result]} Your account is not deleted.`, true);
    }, 'danger');
    keep.focus();
  }, 'danger');
}
