export interface InputHandlers {
  /** A letter, or a space. `at` is the moment the key went down, in milliseconds. Returns whether you are playing. */
  letter(letter: string, at: number): boolean;
  release(): void;
  pause(): void;
  confirm(): void;
  direction(direction: number): void;
  /** Ctrl and Alt together: raises the scope, or lowers it again. With `up` it goes there and nowhere else. Returns whether it is up now. */
  scope(up?: boolean): boolean;
  /** Tab, with or without Alt: the next weapon, or with Shift the one before. Returns false when there is nothing to switch. */
  weapon(step: 1 | -1): boolean;
  /** Alt and a number: that weapon. */
  pick(index: number): void;
  /** Alt is held down, or let go: shows which weapons there are. */
  weaponsShown(shown: boolean): void;
}

/** Held longer than this, Ctrl and Alt work as long as you hold them. A short press switches the scope over. */
const LONG_PRESS = 350;

/** Turns key presses into game actions. */
export function listenToKeyboard(handlers: InputHandlers): { reset(): void } {
  const held: string[] = [];
  const steer = () => {
    const latest = held.at(-1);
    handlers.direction(latest === 'ArrowLeft' ? -1 : latest === 'ArrowRight' ? 1 : 0);
  };
  const letGo = (key: string) => {
    const index = held.indexOf(key);
    if (index >= 0) held.splice(index, 1);
  };

  /** When Ctrl and Alt went down together, or null. */
  let pressed: number | null = null;
  let raised = false;
  /** The Tab key that is down now changes weapons. */
  let switching = false;

  addEventListener('keydown', (e) => {
    if (e.key === 'Alt' || e.key === 'AltGraph' || e.key === 'Control') {
      // Alt on its own would open the browser's menu.
      if (e.key !== 'Control') e.preventDefault();
      if (e.ctrlKey && e.altKey && pressed === null) {
        pressed = e.timeStamp;
        raised = handlers.scope();
      }
      handlers.weaponsShown(e.altKey && !e.ctrlKey);
      return;
    }
    // In full screen Alt+Tab reaches the game. Elsewhere Windows keeps it, but Tab alone does the same.
    if (e.key === 'Tab') {
      // In the menus it moves from button to button, as usual.
      if (!e.repeat) switching = handlers.weapon(e.shiftKey ? -1 : 1);
      if (switching) e.preventDefault();
      return;
    }
    // Sliders, lists and tick boxes on the settings screen need these keys themselves.
    if (e.key !== 'Escape' && e.target instanceof HTMLElement && e.target.matches('input, select')) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.repeat) return;
      letGo(e.key);
      held.push(e.key);
      steer();
      return;
    }
    // Letters still count while you hold Alt to change weapons or aim, but not as part of a shortcut.
    if (e.repeat || e.metaKey || (e.ctrlKey && !e.altKey)) return;
    const digit = e.altKey && !e.ctrlKey ? /^Digit([1-9])$/.exec(e.code)?.[1] : undefined;
    if (digit) {
      e.preventDefault();
      handlers.pick(Number(digit) - 1);
      return;
    }
    // In the menus it presses the button you have chosen, as usual.
    if (e.key === ' ' && e.target instanceof HTMLElement && e.target.closest('button, a')) return;
    const letter = e.key === ' ' ? ' ' : e.altKey ? /^Key([A-Z])$/.exec(e.code)?.[1] : /^[a-z]$/i.exec(e.key)?.[0];
    if (letter) {
      // Outside the game, the space still turns the page.
      if (!handlers.letter(letter.toLowerCase(), e.timeStamp) && letter === ' ') return;
    }
    else if (e.key === 'Backspace') handlers.release();
    else if (e.key === 'Escape') handlers.pause();
    // A focused button or link already handles Enter itself.
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) handlers.confirm();
    else return;
    // Without this, the same press would also choose the first button of the screen that opens now.
    e.preventDefault();
  });
  addEventListener('keyup', (e) => {
    if (pressed !== null && !(e.ctrlKey && e.altKey)) {
      // A hit may have lowered it meanwhile. Letting go must not raise it again.
      if (e.timeStamp - pressed > LONG_PRESS) handlers.scope(!raised);
      pressed = null;
    }
    if (e.key === 'Alt') e.preventDefault();
    if (e.key === 'Alt' || e.key === 'Control') handlers.weaponsShown(e.altKey && !e.ctrlKey);
    letGo(e.key);
    steer();
  });

  return {
    reset() {
      held.length = 0;
      pressed = null;
      handlers.weaponsShown(false);
      steer();
    },
  };
}

/** The right mouse button works like Ctrl and Alt: a click raises the scope or lowers it, holding it keeps the scope up until you let go. */
export function listenToScopeButton(scope: (up?: boolean) => boolean, playing: () => boolean): void {
  let pressed: number | null = null;
  let raised = false;
  addEventListener('pointerdown', (e) => {
    if (e.button !== 2 || !playing()) return;
    pressed = e.timeStamp;
    raised = scope();
  });
  // A second button that goes down or up while another is held counts as a movement.
  const letGo = (e: PointerEvent) => {
    if (pressed === null || e.buttons & 2) return;
    // A hit may have lowered it meanwhile. Letting go must not raise it again.
    if (e.timeStamp - pressed > LONG_PRESS && raised) scope(false);
    pressed = null;
  };
  for (const name of ['pointerup', 'pointermove', 'pointercancel'] as const) addEventListener(name, letGo);
  // The browser's own menu would cover the game.
  addEventListener('contextmenu', (e) => playing() && e.preventDefault());
}

/** Turning the wheel changes the weapon, one for each notch. */
export function listenToWheel(turned: (step: 1 | -1) => void): void {
  let last = -Infinity;
  let free = -Infinity;
  let sum = 0;
  addEventListener('wheel', (e) => {
    // A touchpad sends a stream of tiny turns, which count together.
    if (e.timeStamp - last > 250) sum = 0;
    last = e.timeStamp;
    if (e.timeStamp < free) return;
    sum += e.deltaY;
    if (Math.abs(sum) < 40) return;
    turned(sum > 0 ? 1 : -1);
    free = e.timeStamp + 140;
    sum = 0;
  }, { passive: true });
}

/** Tells where the mouse is in the window: -1 to 1 from edge to edge, y upwards. */
export function listenToMouse(moved: (x: number, y: number) => void): void {
  addEventListener('pointermove', (e) => moved((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2));
}
