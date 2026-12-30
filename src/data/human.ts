/**
 * Cloudflare Turnstile makes sure that a person is here, mostly without them noticing. It guards the accounts and nothing else:
 * nobody meets it who only plays, and it can only appear on the page where somebody signs in or changes their account.
 */

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** Everybody may know these. The second one is Cloudflare's own for trying things out, and always says yes. */
const SITEKEYS = { online: '0x4AAAAAAHJU_7n_nmUEe5wI', here: '1x00000000000000000000AA' } as const;

interface Turnstile {
  render(box: HTMLElement, options: Record<string, unknown>): string;
  remove(widget: string): void;
}

let loaded: Promise<Turnstile> | null = null;
function load(): Promise<Turnstile> {
  return (loaded ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve((window as unknown as { turnstile: Turnstile }).turnstile);
    script.onerror = () => {
      // Something blocks it, or there is no internet. The next time may go better.
      loaded = null;
      script.remove();
      reject(new Error('Turnstile was not loaded'));
    };
    document.head.append(script);
  }));
}

/** Seconds between two looks whether you have left the page. */
const LOOKS = 0.3;

export class Human {
  private proving: Promise<boolean> | null = null;

  /** `asker` finds the part of the page that wants something from the server now, or null when there is none. */
  constructor(private readonly asker: () => HTMLElement | null) {}

  /** Resolves with whether the server believes it. The server remembers it with a cookie, for half a day. */
  prove(): Promise<boolean> {
    return (this.proving ??= this.ask()
      .catch(() => false)
      .finally(() => (this.proving = null)));
  }

  private async ask(): Promise<boolean> {
    const part = this.asker();
    if (!part) return false;
    const turnstile = await load();
    const box = document.createElement('div');
    box.className = 'human';
    const why = box.appendChild(document.createElement('p'));
    why.textContent = 'One tick to show that you are a person. It keeps programs out of the accounts.';
    const place = box.appendChild(document.createElement('div'));
    // Above the smaller things to do, like every other message.
    part.insertBefore(box, part.querySelector(':scope > .row'));
    let widget: string | undefined;
    let looks = 0;
    try {
      const token = await new Promise<string>((resolve, reject) => {
        looks = window.setInterval(() => box.isConnected || reject(new Error('left')), LOOKS * 1000);
        widget = turnstile.render(place, {
          sitekey: ['localhost', '127.0.0.1'].includes(location.hostname) ? SITEKEYS.here : SITEKEYS.online,
          action: 'account',
          appearance: 'interaction-only',
          theme: 'dark',
          callback: resolve,
          'before-interactive-callback': () => {
            box.classList.add('asking');
            box.scrollIntoView({ block: 'nearest' });
          },
          'error-callback': (code: string) => {
            reject(new Error(code));
            return true;
          },
          'unsupported-callback': () => reject(new Error('unsupported')),
        });
      });
      // Each token counts once, so the next proof begins from the start.
      const answer = await fetch('/api/human', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
      return answer.ok;
    } finally {
      clearInterval(looks);
      if (widget !== undefined) turnstile.remove(widget);
      box.remove();
    }
  }
}
