/** Small pieces the pages with forms are made of. */
import type { Trouble } from '../data/account';

export interface Page {
  body: HTMLElement;
  /** False once the player has left it. */
  isOpen(): boolean;
}

export const TROUBLE: Readonly<Record<Trouble, string>> = {
  offline: 'The server can’t be reached. Try again later.',
  busy: 'Too many tries. Wait a minute, then try again.',
  human: 'The check for robots didn’t work. If you use an ad blocker, switch it off for this page and try again.',
  match: 'Email and password don’t match.',
  unconfirmed: 'Confirm your email address first.',
  email: 'That email address doesn’t look right.',
  code: 'That code isn’t right.',
  late: 'That code has expired. Ask for a new one.',
  password: 'A password has 8 to 128 characters.',
  current: 'Your current password isn’t right.',
  out: 'You were signed out. Please sign in again.',
};

export function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

/** One line at the end of a section that tells what happened. */
export function say(section: HTMLElement, text: string, wrong = false): void {
  const line = section.querySelector<HTMLElement>(':scope > output') ?? add(section, 'output');
  line.textContent = text;
  line.className = wrong ? 'wrong' : '';
  // Right below the button, above the smaller things to do.
  section.querySelector(':scope > .row')?.before(line);
}

export function section(body: HTMLElement, title: string, text = ''): HTMLElement {
  const part = add(body, 'section');
  add(part, 'h2', title);
  if (text) add(part, 'p', text);
  return part;
}

/** A button that can't be pressed again before it is done. */
export function button(parent: HTMLElement, text: string, onPress: () => Promise<void> | void, look = ''): HTMLButtonElement {
  const one = add(parent, 'button', text);
  one.type = 'button';
  one.className = look;
  one.addEventListener('click', () => void busy(one, onPress));
  return one;
}

async function busy(one: HTMLButtonElement, what: () => Promise<void> | void): Promise<void> {
  if (one.getAttribute('aria-busy') === 'true') return;
  // Not `disabled`, or the focus would be lost.
  one.setAttribute('aria-busy', 'true');
  try {
    await what();
  } finally {
    one.removeAttribute('aria-busy');
  }
}

/** What a field is for. Password managers and phones understand these. */
const FIELDS = {
  nickname: { label: 'Nickname', type: 'text', autocomplete: 'off', maxLength: 24 },
  email: { label: 'Email', type: 'email', autocomplete: 'username', maxLength: 254 },
  password: { label: 'Password', type: 'password', autocomplete: 'current-password', maxLength: 128 },
  current: { label: 'Current password', type: 'password', autocomplete: 'current-password', maxLength: 128 },
  fresh: { label: 'New password, 8 or more characters', type: 'password', autocomplete: 'new-password', maxLength: 128 },
  code: { label: 'Code from the email', type: 'text', autocomplete: 'one-time-code', maxLength: 12 },
} as const;
export type Field = keyof typeof FIELDS;

/** What the game can tell by itself, without asking the server. */
export function mistakeIn(field: Field, value: string): Trouble | null {
  if (field === 'email') return /^\S+@\S+\.\S+$/.test(value.trim()) ? null : 'email';
  if (field === 'fresh') return value.length >= 8 && value.length <= 128 ? null : 'password';
  if (field === 'code') return value.replace(/\D/g, '').length === 6 ? null : 'code';
  return null;
}

/** Fields below each other and one button. */
export function form<F extends Field>(part: HTMLElement, fields: readonly F[], action: string, onSend: (values: Record<F, string>) => Promise<void>): Record<F, HTMLInputElement> {
  const frame = add(part, 'form');
  // The game says itself what is wrong.
  frame.noValidate = true;
  const inputs = {} as Record<F, HTMLInputElement>;
  for (const name of fields) {
    const { label, ...looks } = FIELDS[name];
    const line = add(frame, 'label');
    add(line, 'span', label);
    const input = Object.assign(add(line, 'input'), looks, { name, spellcheck: false, autocapitalize: 'none' });
    inputs[name] = input;
    if (name === 'code') input.inputMode = 'numeric';
    if (looks.type !== 'password') continue;
    const eye = button(line, 'Show', () => {
      const hidden = input.type === 'password';
      input.type = hidden ? 'text' : 'password';
      eye.textContent = hidden ? 'Hide' : 'Show';
    }, 'eye');
    eye.setAttribute('aria-label', 'Show or hide the password');
  }
  const send = add(frame, 'button', action);
  frame.addEventListener('submit', (e) => {
    e.preventDefault();
    const empty = fields.find((name) => !inputs[name].value.trim());
    if (empty) return inputs[empty].focus();
    for (const name of fields) {
      const mistake = mistakeIn(name, inputs[name].value);
      if (!mistake) continue;
      inputs[name].focus();
      return say(part, TROUBLE[mistake], true);
    }
    void busy(send, () => onSend(Object.fromEntries(fields.map((name) => [name, inputs[name].value])) as Record<F, string>));
  });
  return inputs;
}
