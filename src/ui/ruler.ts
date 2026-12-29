import { PLAYER } from '../config/tuning';
import type { Attack } from '../core/simulation';
import { write } from './radar';

const { halfWidth } = PLAYER;

/** A place on the walkway as a share of the ruler, 0 at its left end and 1 at its right end. */
export function along(x: number): number {
  return Math.max(0, Math.min(1, (x + halfWidth) / (2 * halfWidth)));
}

/** Shows how far you have moved to the left or right, and where the next attack will come down. */
export class Ruler {
  private readonly moved = document.createElement('i');
  private readonly danger = document.createElement('u');
  private readonly you = document.createElement('b');
  private readonly reading = document.createElement('span');

  constructor(root: HTMLElement) {
    const scale = document.createElement('div');
    scale.className = 'scale';
    for (let metre = -halfWidth; metre <= halfWidth; metre++) {
      const mark = document.createElement('small');
      mark.textContent = `${Math.abs(metre)}`;
      mark.style.left = `${along(metre) * 100}%`;
      scale.append(mark);
    }
    this.you.append(this.reading);
    scale.append(this.moved, this.danger, this.you);
    root.append(scale);
  }

  update(x: number, attack: Attack | null): void {
    const place = along(x);
    this.you.style.left = `${(place * 100).toFixed(2)}%`;
    this.moved.style.left = `${(Math.min(place, 0.5) * 100).toFixed(2)}%`;
    this.moved.style.width = `${(Math.abs(place - 0.5) * 100).toFixed(2)}%`;
    const steps = Math.round(Math.abs(x) * 10) / 10;
    write(this.reading, steps === 0 ? '0.0' : `${x < 0 ? '◂ ' : ''}${steps.toFixed(1)}${x > 0 ? ' ▸' : ''}`);
    this.danger.hidden = !attack;
    if (!attack) {
      this.you.classList.remove('hit');
      return;
    }
    const [from, to] = [along(attack.low), along(attack.high)];
    this.danger.style.left = `${from * 100}%`;
    this.danger.style.width = `${(to - from) * 100}%`;
    this.you.classList.toggle('hit', x > attack.low && x < attack.high);
  }
}
