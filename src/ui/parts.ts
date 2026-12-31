/** Small pieces the pages are made of. */
import type { Trouble } from '../data/account';

export interface Page {
  body: HTMLElement;
  /** False once the player has left it. */
  isOpen(): boolean;
}

export const TROUBLE: Readonly<Record<Trouble, string>> = {
  offline: 'The server can’t be reached. Try again later.',
  busy: 'Too many tries. Wait a minute, then try again.',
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
