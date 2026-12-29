/** The letters of an old station departure board. They flip over, one after another, until they show the text. */

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
/** Milliseconds for one flip. */
const FLIP = 48;
/** Rows below this one are out of sight when the board opens, so they show their text at once. */
const MOVING_ROWS = 14;

/** What a flap shows `left` flips before it stops: always another letter than the one before. */
export const passing = (final: string, left: number, start: number): string => (left <= 0 ? final : GLYPHS[(start + left * 7) % GLYPHS.length]!);

/** What stands on so many flaps. Numbers are never cut off: they get more flaps when they need them. */
export function letters(text: string, size: number, right: boolean): string[] {
  const shown = text.toUpperCase();
  return [...(right ? shown.padStart(size) : shown.slice(0, size).padEnd(size))];
}

/** Fills `parent` with `size` flaps that will show `text`. `row` decides when they start to turn. */
export function board(parent: HTMLElement, text: string, { size, row, right = false, still }: { size: number; row: number; right?: boolean; still: boolean }): void {
  const filled = letters(text, size, right);
  // Read out as a whole, instead of letter by letter.
  const words = document.createElement('span');
  words.className = 'spoken';
  words.textContent = text;
  const flaps = document.createElement('span');
  flaps.className = 'flaps';
  flaps.setAttribute('aria-hidden', 'true');
  for (const letter of filled) {
    const flap = document.createElement('i');
    flap.textContent = letter === ' ' ? '\u00a0' : letter;
    flaps.append(flap);
  }
  parent.append(words, flaps);
  if (still || row >= MOVING_ROWS) return;
  const list = [...flaps.children] as HTMLElement[];
  list.forEach((flap, i) => {
    const final = flap.textContent!;
    let left = 3 + Math.floor(i * 0.6) + row + Math.floor(Math.random() * 4);
    const start = Math.floor(Math.random() * GLYPHS.length);
    flap.textContent = '\u00a0';
    const timer = setInterval(() => {
      left--;
      flap.textContent = passing(final, left, start);
      flap.classList.toggle('turning', left > 0);
      if (left <= 0 || !flap.isConnected) clearInterval(timer);
    }, FLIP);
  });
}
