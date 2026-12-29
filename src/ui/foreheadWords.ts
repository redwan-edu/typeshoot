import { showWord } from './letters';
import { spreadWords, wordSize, type Panel, type WordBox } from './wordLayout';

export interface ForeheadWord {
  label: HTMLElement;
  word: string;
  /** Small print above the word: how many more are coming. On a canister: what it does, below the word. */
  note?: string;
  /** Hangs below the point (x, y) instead of around it. */
  hangs?: boolean;
  typed: number;
  locked: boolean;
  hidden: boolean;
  /** Metres from the player's eye. */
  distance: number;
  /** Middle of the forehead on screen, in pixels. */
  x: number;
  y: number;
  /** Height of the forehead on screen, in pixels. */
  forehead: number;
  /** Lean of the head, in radians. */
  tilt: number;
}

/** Places the glowing words on the zombies' foreheads. */
export class ForeheadWords {
  private readonly root = document.getElementById('words')!;
  private readonly ruler = document.createElement('canvas').getContext('2d')!;
  private readonly widths = new Map<string, number>();
  /** Where each word is on screen now. */
  private readonly placed = new Map<HTMLElement, { box: WordBox; size: number; tilt: number; word: string }>();
  private family = '';
  private spacing = 0;
  private textSize = 1;
  /** The letters you type wait for the gun. */
  held = false;
  /** Parts of the display that no word may hide behind. */
  panels: readonly Panel[] = [];

  constructor() {
    this.setStyle(1, false);
  }

  setStyle(textSize: number, easyFont: boolean): void {
    this.textSize = textSize;
    document.documentElement.classList.toggle('easy-font', easyFont);
    const style = getComputedStyle(this.root);
    this.family = `${style.fontWeight} 100px ${style.fontFamily}`;
    this.spacing = parseFloat(style.letterSpacing) / parseFloat(style.fontSize) || 0;
    this.widths.clear();
  }

  add(...labels: HTMLElement[]): void {
    this.root.append(...labels);
  }

  /** While the station is dark, the words are the only light. */
  set dark(value: boolean) {
    this.root.classList.toggle('dark', value);
  }

  /** Nearest zombies keep their place. Words further away move aside. */
  update(words: ForeheadWord[], windowWidth: number, windowHeight: number): void {
    const shown: { word: ForeheadWord; size: number; shift: number; box: WordBox }[] = [];
    for (const word of words.sort((a, b) => Number(b.locked) - Number(a.locked) || a.distance - b.distance)) {
      word.label.hidden = word.hidden;
      if (word.hidden) continue;
      const size = wordSize(word.distance, windowHeight, this.textSize);
      const boxWidth = this.widthOf(word.word) * size + size * 0.7;
      // A leaning word needs a little more height.
      const height = size * 1.45 + Math.abs(Math.sin(word.tilt)) * boxWidth;
      // A word taller than the forehead grows upwards from the brow, so the eyes and jaw stay visible.
      const y = word.hangs ? word.y + height / 2 : word.y - Math.max(0, height - word.forehead) / 2;
      const note = word.note ? size * NOTE : 0;
      const shift = word.hangs ? -note / 2 : note / 2;
      shown.push({ word, size, shift, box: { x: word.x, y: y - shift, width: boxWidth, height: height + note } });
    }
    this.placed.clear();
    spreadWords(shown.map((s) => s.box), windowWidth, windowHeight, this.panels);
    for (const { word, size, shift, box } of shown) {
      const { label } = word;
      showWord(label, word.word, word.typed);
      showNote(label, word.note ?? '');
      // The note sits next to the word; the word itself stays where it was.
      box.y += shift;
      this.placed.set(label, { box, size, tilt: word.tilt, word: word.word });
      label.classList.toggle('locked', word.locked);
      label.classList.toggle('held', word.locked && this.held);
      label.style.fontSize = `${size}px`;
      label.style.zIndex = word.locked ? '1000' : `${Math.round(500 - word.distance * 10)}`;
      label.style.transform = `translate(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px) translate(-50%, -50%) rotate(${word.tilt.toFixed(3)}rad)`;
    }
  }

  /** Middle of one letter on screen, in pixels, or null while the word is hidden. */
  letterAt(label: HTMLElement, letter: number): { x: number; y: number; size: number } | null {
    const place = this.placed.get(label);
    if (!place) return null;
    const { box, size, tilt, word } = place;
    const along = ((letter + 0.5) / word.length - 0.5) * this.widthOf(word) * size;
    return { x: box.x + Math.cos(tilt) * along, y: box.y + Math.sin(tilt) * along, size };
  }

  /** The word is gone: what is left of it glows for a moment and burns up. Whatever comes next on this label burns in. */
  burnUp(label: HTMLElement): void {
    if (!this.placed.has(label)) return;
    // One that never ends can't be finished either.
    for (const animation of label.getAnimations()) if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
    const ash = label.cloneNode(true) as HTMLElement;
    ash.classList.add('ash');
    ash.addEventListener('animationend', (e) => e.target === ash && ash.remove());
    this.root.append(ash);
    label.animate(BURN_IN, { duration: 520, easing: 'ease-out' });
  }

  clear(): void {
    this.root.replaceChildren();
    this.placed.clear();
  }

  /** Width of a word when its letters are one pixel high. */
  private widthOf(word: string): number {
    let width = this.widths.get(word);
    if (width === undefined) {
      this.ruler.font = this.family;
      width = this.ruler.measureText(word).width / 100 + word.length * this.spacing;
      this.widths.set(word, width);
    }
    return width;
  }
}

/** Height of the small print, compared to the letters. */
const NOTE = 0.5;

/** A new word glows its way into the skin, once the old one is nearly gone. */
const BURN_IN: Keyframe[] = [
  { opacity: 0, filter: 'brightness(3) blur(6px)' },
  { opacity: 0, filter: 'brightness(3) blur(6px)', offset: 0.5 },
  { opacity: 1, filter: 'brightness(1) blur(0)' },
];

function showNote(label: HTMLElement, text: string): void {
  let note = label.querySelector('i');
  if (!text) {
    note?.remove();
    return;
  }
  if (!note) {
    note = document.createElement('i');
    label.append(note);
  }
  if (note.textContent !== text) note.textContent = text;
}
