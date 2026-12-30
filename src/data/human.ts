/** Cloudflare Turnstile makes sure that a person is here, mostly without them noticing. It never stands in the way of playing. */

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

export class Human {
  private proving: Promise<boolean> | null = null;

  /** `box` is where Turnstile appears, should it ever need a click. */
  constructor(private readonly box: HTMLElement) {}

  /** Resolves with whether the server believes it. The server remembers it with a cookie. */
  prove(): Promise<boolean> {
    return (this.proving ??= this.ask()
      .catch(() => false)
      .finally(() => (this.proving = null)));
  }

  private async ask(): Promise<boolean> {
    const turnstile = await load();
    const place = this.box.appendChild(document.createElement('div'));
    let widget: string | undefined;
    try {
      const token = await new Promise<string>((resolve, reject) => {
        widget = turnstile.render(place, {
          sitekey: ['localhost', '127.0.0.1'].includes(location.hostname) ? SITEKEYS.here : SITEKEYS.online,
          action: 'landing',
          appearance: 'interaction-only',
          theme: 'dark',
          callback: resolve,
          'before-interactive-callback': () => this.box.classList.add('asking'),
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
      if (widget !== undefined) turnstile.remove(widget);
      place.remove();
      this.box.classList.remove('asking');
    }
  }
}
