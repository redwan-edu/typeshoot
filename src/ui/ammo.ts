import { WEAPONS } from '../config/weapons';
import type { Magazines } from '../core/magazines';
import { write } from './radar';

/** At most this share of a magazine is little, and then very little. */
const LOW = 1 / 3;
const LAST = 0.15;

/** The rounds in the gun you hold, bottom right: how many are left, out of how many, and a bar that fills up again during a reload. */
export class Ammo {
  private readonly name = document.createElement('span');
  private readonly left = document.createElement('b');
  private readonly holds = document.createElement('small');
  private readonly bar = document.createElement('i');
  private label = '';

  constructor(private readonly root: HTMLElement) {
    root.append(this.name, this.left, this.holds, this.bar);
  }

  update({ kind, left, holds, reloading }: Pick<Magazines, 'kind' | 'left' | 'holds' | 'reloading'>): void {
    const { root } = this;
    const { name, reload } = WEAPONS[kind];
    const busy = reloading !== null;
    write(this.name, busy ? 'Reloading' : name);
    write(this.left, `${left}`);
    write(this.holds, `/${holds}`);
    this.bar.style.setProperty('--full', `${busy ? Math.min(1, reloading / reload) : left / holds}`);
    root.classList.toggle('busy', busy);
    root.classList.toggle('low', !busy && left <= holds * LOW);
    root.classList.toggle('last', !busy && left <= holds * LAST);
    const label = `${name}, ${busy ? 'reloading' : `${left} of ${holds} rounds left`}`;
    if (label !== this.label) root.setAttribute('aria-label', (this.label = label));
  }
}
