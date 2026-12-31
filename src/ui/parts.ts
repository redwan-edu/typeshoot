/** Small pieces the pages are made of. */
import type { Trouble } from '../data/account';

export interface Page {
  body: HTMLElement;
  /** False once the player has left it. */
  isOpen(): boolean;
  /** Saves what is written there. False if that can't be: then there is something to read before you go. */
  keep?: (() => Promise<boolean>) | undefined;
}

/** Milliseconds. By then it is safe on this computer, and only the server is slow. */
const PATIENCE = 3000;

/** The button that closes a page. Nothing you have written there gets lost. */
export async function leave(page: Page, close: () => void): Promise<void> {
  const kept = await Promise.race([page.keep?.() ?? true, new Promise<true>((resolve) => setTimeout(resolve, PATIENCE, true))]);
  if (kept && page.isOpen()) close();
}

/** While nobody can sign in yet. */
export const SOON = 'Signing in opens soon. Your scores are kept in this browser and come along.';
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
